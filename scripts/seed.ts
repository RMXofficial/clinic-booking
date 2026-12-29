import type pg from "pg";
import { addDays, freeSlots, localDate, weekdayOf } from "../src/lib/time.ts";
import { hashPassword } from "../src/server/password.ts";
import { adminUrl, inTransaction, withAdmin } from "./admin.ts";

/** For local demos only. Everyone and everything here is invented. */
export const DEMO_PASSWORD = "linden-demo-2027";
export const DEMO = { patient: "mila@patients.test", doctor: "dr.petrov@linden.test", admin: "admin@linden.test" };

const DOCTORS = [
  // Half-hour visits, Monday to Friday with a lunch break
  {
    email: DEMO.doctor,
    name: "Dr. Goran Petrov",
    specialty: "General practice",
    slotMinutes: 30,
    priceCents: 3500,
    days: [1, 2, 3, 4, 5],
    windows: [[480, 720], [780, 960]],
  },
  {
    email: "dr.ilic@linden.test",
    name: "Dr. Sanja Ilić",
    specialty: "Dermatology",
    slotMinutes: 20,
    priceCents: 5000,
    days: [1, 3, 5, 6],
    windows: [[540, 780]],
  },
  {
    email: "dr.weber@linden.test",
    name: "Dr. Anna Weber",
    specialty: "Cardiology",
    slotMinutes: 45,
    priceCents: 7000,
    days: [2, 4],
    windows: [[600, 1080]],
  },
];

const PATIENTS = [
  { email: DEMO.patient, name: "Mila Horvat", phone: "+000 555 0101" },
  { email: "tom@patients.test", name: "Tom Berger", phone: "+000 555 0102" },
  { email: "lea@patients.test", name: "Lea Novak", phone: "+000 555 0103" },
];

/** Does nothing if there are already users, so it can never mix into real data. */
export async function seed(url: string): Promise<boolean> {
  return withAdmin(url, (db) =>
    inTransaction(db, "begin", async () => {
      if ((await db.query("select 1 from users limit 1")).rowCount) return false;
      const hash = await hashPassword(DEMO_PASSWORD);
      const addUser = async (email: string, role: string): Promise<string> => {
        const { rows } = await db.query(
          "insert into users (email, password_hash, role) values ($1, $2, $3) returning id",
          [email, hash, role],
        );
        return rows[0].id;
      };

      await addUser(DEMO.admin, "admin");
      const patients: string[] = [];
      for (const { email, name, phone } of PATIENTS) {
        const id = await addUser(email, "patient");
        await db.query("insert into patients (id, full_name, phone) values ($1, $2, $3)", [id, name, phone]);
        patients.push(id);
      }
      for (const doctor of DOCTORS) {
        const id = await addUser(doctor.email, "doctor");
        await db.query(
          "insert into doctors (id, display_name, specialty, slot_minutes, price_cents) values ($1, $2, $3, $4, $5)",
          [id, doctor.name, doctor.specialty, doctor.slotMinutes, doctor.priceCents],
        );
        for (const weekday of doctor.days) {
          for (const [start, end] of doctor.windows) {
            await db.query(
              "insert into working_hours (doctor_id, weekday, start_minute, end_minute) values ($1, $2, $3, $4)",
              [id, weekday, start, end],
            );
          }
        }
        if (doctor.email === DEMO.doctor) await addVisits(db, id, doctor, patients);
      }
      return true;
    }),
  );
}

/** A few paid visits on the doctor's next working day. */
async function addVisits(
  db: pg.Client,
  doctorId: string,
  doctor: { slotMinutes: number; priceCents: number; days: number[]; windows: number[][] },
  patients: string[],
): Promise<void> {
  const now = new Date();
  let date = addDays(localDate(now), 1);
  while (!doctor.days.includes(weekdayOf(date))) date = addDays(date, 1);
  const hours = doctor.windows.map(([start, end]) => ({
    weekday: weekdayOf(date),
    startMinute: start!,
    endMinute: end!,
  }));
  const slots = freeSlots({ date, hours, slotMinutes: doctor.slotMinutes, busy: [], now });
  const visits = [
    { slot: slots[1]!, patient: patients[0]!, reason: "Yearly check-up" },
    { slot: slots[2]!, patient: patients[1]!, reason: "Cough that will not go away" },
    { slot: slots[9]!, patient: patients[2]!, reason: "Results of a blood test" },
  ];
  for (const { slot, patient, reason } of visits) {
    const { rows } = await db.query(
      `insert into appointments (doctor_id, patient_id, starts_at, ends_at, status, price_cents, reason)
       values ($1, $2, $3, $4, 'confirmed', $5, $6) returning id`,
      [doctorId, patient, slot.startsAt, slot.endsAt, doctor.priceCents, reason],
    );
    await db.query("insert into payments (appointment_id, amount_cents, status) values ($1, $2, 'paid')", [
      rows[0].id,
      doctor.priceCents,
    ]);
  }
}

if (import.meta.main) {
  console.log((await seed(adminUrl())) ? "Demo data added." : "Skipped: the database already has users.");
}
