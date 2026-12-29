import type { Metadata } from "next";
import Link from "next/link";
import { Visit } from "../../components/visit.tsx";
import { localDate } from "../../lib/time.ts";
import { listAppointments } from "../../server/appointments.ts";
import { listDoctors } from "../../server/doctors.ts";
import { requireRole } from "../../server/page.ts";

export const metadata: Metadata = { title: "Administration" };

export default async function AdminPage() {
  const user = await requireRole("admin", "/admin");
  const [doctors, all] = await Promise.all([listDoctors(), listAppointments(user)]);
  const today = localDate(new Date());
  const refunds = all.filter((visit) => visit.paymentStatus === "refund_due");
  const coming = all.filter(
    (visit) =>
      localDate(visit.startsAt) >= today && (visit.status === "confirmed" || visit.status === "pending_payment"),
  );
  return (
    <>
      <h1>Administration</h1>
      <h2>Working hours</h2>
      <ul className="links">
        {doctors.map((doctor) => (
          <li key={doctor.id}>
            <Link href={`/admin/doctors/${doctor.id}`}>{doctor.name}</Link>
          </li>
        ))}
      </ul>
      {refunds.length > 0 && (
        <>
          <h2>Refunds due</h2>
          <p>Make these refunds at the payment provider. This app does not move money.</p>
          <ul className="visits">
            {refunds.map((visit) => (
              <Visit key={visit.id} visit={visit} viewer="admin" />
            ))}
          </ul>
        </>
      )}
      <h2>Coming visits</h2>
      {coming.length === 0 ? (
        <p className="empty">Nothing booked.</p>
      ) : (
        <ul className="visits">
          {coming.map((visit) => (
            <Visit key={visit.id} visit={visit} viewer="admin" />
          ))}
        </ul>
      )}
    </>
  );
}
