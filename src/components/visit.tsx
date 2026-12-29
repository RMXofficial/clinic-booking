import { formatPrice } from "../lib/money.ts";
import { formatDay, formatTime } from "../lib/time.ts";
import type { Appointment } from "../server/appointments.ts";
import { VisitActions } from "./visit-actions.tsx";

const STATUS: Record<Appointment["status"], string> = {
  pending_payment: "Waiting for payment",
  expired: "Expired, not paid in time",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
};

function statusText({ status, paymentStatus, holdExpiresAt }: Appointment): string {
  if (paymentStatus === "refund_due") return `${STATUS[status]}, refund due`;
  if (status !== "pending_payment") return STATUS[status];
  const until = `held until ${formatTime(holdExpiresAt)}`;
  return paymentStatus === "failed" ? `Payment declined, ${until}` : `${STATUS[status]}, ${until}`;
}

type Props = { visit: Appointment; viewer: "patient" | "doctor" | "admin"; showDay?: boolean };

/** One appointment, with what the viewer needs to know and may do. */
export function Visit({ visit, viewer, showDay = true }: Props) {
  const start = formatTime(visit.startsAt);
  const active = visit.status === "confirmed" || visit.status === "pending_payment";
  const canCancel = active && viewer !== "doctor" && visit.startsAt > new Date();
  const canPay = visit.status === "pending_payment" && viewer === "patient";
  const people = [viewer !== "doctor" && visit.doctorName, viewer !== "patient" && visit.patientName];
  return (
    <li className={`visit ${visit.status}`}>
      <p className="when">
        <time dateTime={visit.startsAt.toISOString()}>
          <strong>
            {start} to {formatTime(visit.endsAt)}
          </strong>
          {showDay && <span>{formatDay(visit.startsAt)}</span>}
        </time>
      </p>
      <div className="what">
        <p>
          <strong>{people.filter(Boolean).join(" with ")}</strong>
          {viewer !== "patient" && <span className="quiet"> {visit.patientPhone}</span>}
        </p>
        <p>{visit.reason}</p>
        <p className="status">
          {statusText(visit)}
          {viewer !== "doctor" && <span className="quiet"> {formatPrice(visit.priceCents)}</span>}
        </p>
      </div>
      {(canPay || canCancel) && (
        <VisitActions
          id={visit.id}
          about={`${visit.doctorName}, ${formatDay(visit.startsAt)}, ${start}`}
          canPay={canPay}
          canCancel={canCancel}
        />
      )}
    </li>
  );
}
