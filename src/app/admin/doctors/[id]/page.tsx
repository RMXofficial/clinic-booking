import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HoursEditor } from "../../../../components/hours-editor.tsx";
import { getHours, listDoctors } from "../../../../server/doctors.ts";
import { requireRole } from "../../../../server/page.ts";

export const metadata: Metadata = { title: "Working hours" };

export default async function DoctorHoursPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireRole("admin", `/admin/doctors/${id}`);
  const doctor = (await listDoctors()).find((item) => item.id === id);
  if (!doctor) notFound();
  return (
    <>
      <p>
        <Link href="/admin">Administration</Link>
      </p>
      <h1>Working hours of {doctor.name}</h1>
      <p>Belgrade time. Visits that are already booked stay, even outside the new hours.</p>
      <HoursEditor doctorId={doctor.id} initial={await getHours(doctor.id)} />
    </>
  );
}
