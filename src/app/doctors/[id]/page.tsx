import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BookingForm } from "../../../components/booking-form.tsx";
import { formatPrice } from "../../../lib/money.ts";
import { BOOKING_DAYS, addDays, formatDate, formatTime, isValidDate, localDate } from "../../../lib/time.ts";
import { doctorWithSlots } from "../../../server/doctors.ts";
import { AppError } from "../../../server/errors.ts";
import { currentUser } from "../../../server/page.ts";

export const metadata: Metadata = { title: "Choose a time" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function DoctorPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const today = localDate(new Date());
  const last = addDays(today, BOOKING_DAYS);
  const asked = (await searchParams).from;
  const inRange = typeof asked === "string" && isValidDate(asked) && asked >= today && asked <= last;
  const from = inRange ? asked : today;

  const user = await currentUser();
  const { doctor, days } = await doctorWithSlots(id, from, 7).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  const path = `/doctors/${id}?from=${from}`;
  const earlier = addDays(from, -7) < today ? today : addDays(from, -7);
  const later = addDays(from, 7);

  return (
    <>
      <h1>{doctor.name}</h1>
      <p>
        {doctor.specialty}. {doctor.slotMinutes} minutes, {formatPrice(doctor.priceCents)}.
      </p>
      <nav className="week" aria-label="Weeks">
        {from > today && <Link href={`/doctors/${id}?from=${earlier}`}>Earlier</Link>}
        <span>
          {formatDate(from, "d LLL")} to {formatDate(addDays(from, 6), "d LLL yyyy")}
        </span>
        {later <= last && <Link href={`/doctors/${id}?from=${later}`}>Later</Link>}
      </nav>
      <BookingForm
        key={from}
        doctorId={doctor.id}
        // Labels are made here so that the browser's own time zone plays no part
        days={days.map(({ date, slots }) => ({
          date,
          weekday: formatDate(date, "ccc"),
          day: formatDate(date, "d LLL"),
          slots: slots.map(({ startsAt }) => ({ startsAt: startsAt.toISOString(), label: formatTime(startsAt) })),
        }))}
        role={user?.role}
        loginPath={`/login?next=${encodeURIComponent(path)}`}
        price={formatPrice(doctor.priceCents)}
      />
    </>
  );
}
