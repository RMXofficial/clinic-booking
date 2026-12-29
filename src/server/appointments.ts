import type pg from "pg";
import { dayBounds, localDate } from "../lib/time.ts";
import { asActor, audit, violatedConstraint, type User } from "./db.ts";
import { loadDoctor, loadSlots } from "./doctors.ts";
import { AppError, notFound } from "./errors.ts";

export type Appointment = {
  id: string;
  doctorId: string;
  doctorName: string;
  patientName: string;
  patientPhone: string;
  startsAt: Date;
  endsAt: Date;
  /** "expired" is a hold that ran out and has not been cleaned up yet. */
  status: "pending_payment" | "expired" | "confirmed" | "cancelled";
  holdExpiresAt: Date;
  priceCents: number;
  reason: string;
  /** Always null for doctors: row-level security hides payments from them. */
  paymentStatus: "pending" | "paid" | "failed" | "refund_due" | null;
};

// No role filter here on purpose: row-level security limits the rows.
const SELECT = `
  select a.id, a.doctor_id as "doctorId", d.display_name as "doctorName",
    p.full_name as "patientName", p.phone as "patientPhone",
    a.starts_at as "startsAt", a.ends_at as "endsAt",
    case when a.status = 'pending_payment' and a.hold_expires_at <= now() then 'expired' else a.status end as status,
    a.hold_expires_at as "holdExpiresAt", a.price_cents as "priceCents", a.reason,
    (select status from payments where appointment_id = a.id order by created_at desc limit 1) as "paymentStatus"
  from appointments a
  join doctors d on d.id = a.doctor_id
  join patients p on p.id = a.patient_id`;

export async function listAppointments(
  user: User,
  range: { from?: string | undefined; to?: string | undefined } = {},
): Promise<Appointment[]> {
  const { rows } = await asActor(user, (db) =>
    db.query<Appointment>(
      `${SELECT}
       where ($1::timestamptz is null or a.starts_at >= $1) and ($2::timestamptz is null or a.starts_at < $2)
       order by a.starts_at desc limit 500`,
      [range.from ? dayBounds(range.from).startsAt : null, range.to ? dayBounds(range.to).endsAt : null],
    ),
  );
  return rows.reverse();
}

async function load(db: pg.PoolClient, id: string): Promise<Appointment> {
  const { rows } = await db.query<Appointment>(`${SELECT} where a.id = $1`, [id]);
  // The same answer for "does not exist" and "not yours".
  if (!rows[0]) throw notFound();
  return rows[0];
}

export const getAppointment = (user: User, id: string) => asActor(user, (db) => load(db, id));

export async function book(
  patient: User,
  input: { doctorId: string; startsAt: Date; reason: string },
): Promise<Appointment> {
  const slotTaken = () => new AppError(409, "slot_taken", "Someone has just taken this time. Choose another one.");
  try {
    return await asActor(patient, async (db) => {
      const doctor = await loadDoctor(db, input.doctorId);
      await db.query("select release_expired_holds($1, $2)", [doctor.id, patient.id]);

      const slot = await findSlot(db, doctor, input.startsAt);
      if (slot === "taken") throw slotTaken();
      // The check above gives good messages. The exclusion constraints decide.
      const { rows } = await db.query<{ id: string }>(
        `insert into appointments (doctor_id, patient_id, starts_at, ends_at, price_cents, reason)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [doctor.id, patient.id, slot.startsAt, slot.endsAt, doctor.priceCents, input.reason],
      );
      const id = rows[0]!.id;
      await audit(db, patient, "appointment_booked", id);
      return load(db, id);
    });
  } catch (error) {
    const constraint = violatedConstraint(error);
    if (constraint === "appointments_doctor_no_overlap") throw slotTaken();
    if (constraint === "appointments_patient_no_overlap") {
      throw new AppError(409, "patient_busy", "You already have an appointment at this time.");
    }
    throw error;
  }
}

async function findSlot(db: pg.PoolClient, doctor: Awaited<ReturnType<typeof loadDoctor>>, startsAt: Date) {
  const matches = (slot: { startsAt: Date }) => slot.startsAt.getTime() === startsAt.getTime();
  const [day] = await loadSlots(db, doctor, localDate(startsAt), 1);
  const slot = day!.slots.find(matches);
  if (slot) return slot;
  const { rows } = await db.query("select 1 from busy_ranges($1, $2, $2::timestamptz + interval '1 second')", [
    doctor.id,
    startsAt,
  ]);
  if (rows.length > 0) return "taken" as const;
  throw new AppError(422, "not_a_slot", "This time cannot be booked.", { startsAt: "Not an available time." });
}

export async function cancel(user: User, id: string): Promise<Appointment> {
  return asActor(user, async (db) => {
    await load(db, id);
    const { rowCount } = await db.query(
      `update appointments set status = 'cancelled', cancelled_at = now()
       where id = $1 and status <> 'cancelled' and starts_at > now()`,
      [id],
    );
    if (rowCount === 0) {
      throw new AppError(409, "not_cancellable", "This appointment has started or is already cancelled.");
    }
    await audit(db, user, "appointment_cancelled", id);
    return load(db, id);
  });
}
