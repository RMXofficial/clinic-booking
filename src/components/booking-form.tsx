"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Role } from "../server/db.ts";
import { send } from "./api.ts";
import { payFor } from "./pay.ts";

type Day = { date: string; weekday: string; day: string; slots: { startsAt: string; label: string }[] };
type Props = { doctorId: string; days: Day[]; role: Role | undefined; loginPath: string; price: string };

export function BookingForm({ doctorId, days, role, loginPath, price }: Props) {
  const router = useRouter();
  const [date, setDate] = useState(days.find((day) => day.slots.length > 0)?.date);
  const [startsAt, setStartsAt] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = days.find((day) => day.date === date);

  if (!chosen) return <p className="empty">No free times in this week. Try a later one.</p>;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    if (!startsAt) return setProblem("Choose a time first.");
    setBusy(true);
    setProblem("");
    const booked = await send<{ appointment: { id: string } }>("POST", "/appointments", { doctorId, startsAt, reason });
    if (booked.error) {
      setBusy(false);
      setProblem(booked.error.fields?.reason ?? booked.error.message);
      if (booked.error.code === "slot_taken" || booked.error.code === "not_a_slot") {
        setStartsAt("");
        router.refresh(); // show what is still free
      }
      return;
    }
    // The time is held now. If the payment cannot start, the list offers to try again.
    if (await payFor(booked.data.appointment.id)) router.push("/appointments");
  }

  return (
    <form className="booking" onSubmit={onSubmit}>
      <fieldset>
        <legend>Day</legend>
        <div className="days">
          {days.map((day) => (
            <label key={day.date} className="choice">
              <input
                type="radio"
                name="day"
                value={day.date}
                checked={day.date === date}
                disabled={day.slots.length === 0}
                onChange={() => {
                  setDate(day.date);
                  setStartsAt("");
                }}
              />
              <span>
                <strong>{day.weekday}</strong> {day.day}
                <small>{day.slots.length === 0 ? "None free" : `${day.slots.length} free`}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Time in Belgrade</legend>
        <div className="times">
          {chosen.slots.map((slot) => (
            <label key={slot.startsAt} className="choice">
              <input
                type="radio"
                name="startsAt"
                value={slot.startsAt}
                checked={slot.startsAt === startsAt}
                onChange={() => setStartsAt(slot.startsAt)}
              />
              <span>{slot.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {role === undefined && (
        <p>
          <Link className="button" href={loginPath}>
            Sign in to book
          </Link>
        </p>
      )}
      {role === "patient" && (
        <div className="confirm">
          <div className="field">
            <label htmlFor="reason">Reason for the visit</label>
            <p id="reason-hint" className="quiet">
              One sentence is enough. Only the doctor and the administrator see it.
            </p>
            <textarea id="reason" name="reason" rows={2} maxLength={500} aria-describedby="reason-hint" />
          </div>
          <p role="alert" className="error">
            {problem}
          </p>
          <button type="submit" disabled={busy}>
            {busy ? "Booking" : `Book and pay ${price}`}
          </button>
          <p className="quiet">The time is held for 15 minutes while you pay.</p>
        </div>
      )}
      {(role === "doctor" || role === "admin") && <p className="quiet">Only patients can book.</p>}
    </form>
  );
}
