import type { Metadata } from "next";
import Link from "next/link";
import { formatPrice } from "../lib/money.ts";
import { formatDay, formatTime, localDate } from "../lib/time.ts";
import { doctorWithSlots, listDoctors } from "../server/doctors.ts";

export const metadata: Metadata = { title: { absolute: "Linden Street Clinic: book a visit online" } };

export default async function HomePage() {
  const today = localDate(new Date());
  const doctors = await Promise.all(
    (await listDoctors()).map(async (doctor) => {
      const { days } = await doctorWithSlots(doctor.id, today, 14);
      return { ...doctor, next: days.flatMap((day) => day.slots)[0] };
    }),
  );
  return (
    <>
      <div className="intro">
        <h1>Choose a doctor, then a time</h1>
        <p>Free times are shown without an account. You register when you book, and the visit is paid online.</p>
      </div>
      <ul className="doctors">
        {doctors.map((doctor) => (
          <li key={doctor.id}>
            <div>
              <h2>
                <Link href={`/doctors/${doctor.id}`}>{doctor.name}</Link>
              </h2>
              <p>{doctor.specialty}</p>
              <p className="quiet">
                {doctor.slotMinutes} minutes, {formatPrice(doctor.priceCents)}
              </p>
            </div>
            <p className="next-free">
              {doctor.next ? (
                <>
                  <span className="quiet">Next free time</span>
                  <strong>{formatTime(doctor.next.startsAt)}</strong>
                  <span>{formatDay(doctor.next.startsAt)}</span>
                </>
              ) : (
                <span className="quiet">No free time in the next two weeks</span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
