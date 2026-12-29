import type pg from "pg";
import { addDays, dayBounds, freeSlots, isInsideHours, type Hours, type Range } from "../lib/time.ts";
import { ANONYMOUS, asActor, audit, violatedConstraint, type User } from "./db.ts";
import { AppError, notFound } from "./errors.ts";

export type Doctor = { id: string; name: string; specialty: string; slotMinutes: number; priceCents: number };

const DOCTOR = `id, display_name as name, specialty, slot_minutes as "slotMinutes", price_cents as "priceCents"`;
const HOURS = `weekday, start_minute as "startMinute", end_minute as "endMinute"`;

export async function listDoctors(): Promise<Doctor[]> {
  const { rows } = await asActor(ANONYMOUS, (db) =>
    db.query<Doctor>(`select ${DOCTOR} from doctors order by display_name`),
  );
  return rows;
}

export async function loadDoctor(db: pg.PoolClient, id: string): Promise<Doctor> {
  const { rows } = await db.query<Doctor>(`select ${DOCTOR} from doctors where id = $1`, [id]);
  if (!rows[0]) throw notFound();
  return rows[0];
}

export async function loadHours(db: pg.PoolClient, doctorId: string): Promise<Hours[]> {
  const { rows } = await db.query<Hours>(
    `select ${HOURS} from working_hours where doctor_id = $1 order by weekday, start_minute`,
    [doctorId],
  );
  return rows;
}

/** Free slots for a number of consecutive dates. */
export async function loadSlots(db: pg.PoolClient, doctor: Doctor, from: string, days: number) {
  const now = new Date();
  const dates = Array.from({ length: days }, (_, index) => addDays(from, index));
  const hours = await loadHours(db, doctor.id);
  const { rows: busy } = await db.query<Range>(
    `select starts_at as "startsAt", ends_at as "endsAt" from busy_ranges($1, $2, $3)`,
    [doctor.id, dayBounds(from).startsAt, dayBounds(addDays(from, days - 1)).endsAt],
  );
  return dates.map((date) => ({
    date,
    slots: freeSlots({ date, hours, slotMinutes: doctor.slotMinutes, busy, now }),
  }));
}

export async function doctorWithSlots(id: string, from: string, days: number) {
  return asActor(ANONYMOUS, async (db) => {
    const doctor = await loadDoctor(db, id);
    return { doctor, days: await loadSlots(db, doctor, from, days) };
  });
}

export async function getHours(doctorId: string): Promise<Hours[]> {
  return asActor(ANONYMOUS, async (db) => {
    await loadDoctor(db, doctorId);
    return loadHours(db, doctorId);
  });
}

/** Replaces the whole week. Existing appointments stay; the count says how many are now outside. */
export async function replaceHours(admin: User, doctorId: string, hours: Hours[]) {
  try {
    return await asActor(admin, async (db) => {
      await loadDoctor(db, doctorId);
      await db.query("delete from working_hours where doctor_id = $1", [doctorId]);
      for (const { weekday, startMinute, endMinute } of hours) {
        await db.query(
          "insert into working_hours (doctor_id, weekday, start_minute, end_minute) values ($1, $2, $3, $4)",
          [doctorId, weekday, startMinute, endMinute],
        );
      }
      await audit(db, admin, "working_hours_changed", doctorId);
      const { rows: upcoming } = await db.query<Range>(
        `select starts_at as "startsAt", ends_at as "endsAt" from appointments
         where doctor_id = $1 and starts_at > now()
           and (status = 'confirmed' or (status = 'pending_payment' and hold_expires_at > now()))`,
        [doctorId],
      );
      return {
        hours: await loadHours(db, doctorId),
        outsideHours: upcoming.filter((range) => !isInsideHours(range, hours)).length,
      };
    });
  } catch (error) {
    // Input overlaps are refused earlier, so this means two people saved at once.
    if (violatedConstraint(error) === "working_hours_no_overlap") {
      throw new AppError(409, "changed_meanwhile", "Someone else changed these hours. Reload and try again.");
    }
    throw error;
  }
}
