import type { Metadata } from "next";
import Link from "next/link";
import { Visit } from "../../components/visit.tsx";
import { addDays, formatDate, isValidDate, localDate } from "../../lib/time.ts";
import { listAppointments } from "../../server/appointments.ts";
import { requireRole } from "../../server/page.ts";

export const metadata: Metadata = { title: "My schedule" };

type Props = { searchParams: Promise<{ from?: string | string[] }> };

export default async function SchedulePage({ searchParams }: Props) {
  const user = await requireRole("doctor", "/schedule");
  const asked = (await searchParams).from;
  const from = typeof asked === "string" && isValidDate(asked) ? asked : localDate(new Date());
  const to = addDays(from, 6);
  const visits = (await listAppointments(user, { from, to })).filter(
    (visit) => visit.status === "confirmed" || visit.status === "pending_payment",
  );
  const days = Map.groupBy(visits, (visit) => localDate(visit.startsAt));
  return (
    <>
      <h1>My schedule</h1>
      <nav className="week" aria-label="Weeks">
        <Link href={`/schedule?from=${addDays(from, -7)}`}>Earlier</Link>
        <span>
          {formatDate(from, "d LLL")} to {formatDate(to, "d LLL yyyy")}
        </span>
        <Link href={`/schedule?from=${addDays(from, 7)}`}>Later</Link>
      </nav>
      {visits.length === 0 && <p className="empty">No visits in this week.</p>}
      {[...days].map(([date, items]) => (
        <section key={date} aria-labelledby={`day-${date}`}>
          <h2 id={`day-${date}`}>{formatDate(date, "cccc d LLLL")}</h2>
          <ul className="visits">
            {items.map((visit) => (
              <Visit key={visit.id} visit={visit} viewer="doctor" showDay={false} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
