import type { Metadata } from "next";
import Link from "next/link";
import { Visit } from "../../components/visit.tsx";
import { listAppointments } from "../../server/appointments.ts";
import { requireRole } from "../../server/page.ts";

export const metadata: Metadata = { title: "My appointments" };

export default async function AppointmentsPage() {
  const user = await requireRole("patient", "/appointments");
  const visits = await listAppointments(user);
  const now = new Date();
  const isComing = (visit: (typeof visits)[number]) =>
    visit.endsAt > now && (visit.status === "confirmed" || visit.status === "pending_payment");
  const coming = visits.filter(isComing);
  const other = visits.filter((visit) => !isComing(visit)).reverse();
  return (
    <>
      <h1>My appointments</h1>
      {coming.length > 0 ? (
        <ul className="visits">
          {coming.map((visit) => (
            <Visit key={visit.id} visit={visit} viewer="patient" />
          ))}
        </ul>
      ) : (
        <p className="empty">
          Nothing booked. <Link href="/">Choose a doctor</Link>
        </p>
      )}
      {other.length > 0 && (
        <>
          <h2>Past and cancelled</h2>
          <ul className="visits">
            {other.map((visit) => (
              <Visit key={visit.id} visit={visit} viewer="patient" />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
