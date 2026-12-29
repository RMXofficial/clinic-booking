"use client";

import { useState, type FormEvent } from "react";
import { clockToMinutes, minutesToClock } from "../lib/clock.ts";
import type { Hours } from "../lib/time.ts";
import { send } from "./api.ts";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MIDNIGHT = 1440;

type Row = { key: number; weekday: number; start: string; end: string };

export function HoursEditor({ doctorId, initial }: { doctorId: string; initial: Hours[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map((hours, key) => ({
      key,
      weekday: hours.weekday,
      start: minutesToClock(hours.startMinute),
      // A time input has no 24:00, so closing at midnight is shown as 00:00
      end: minutesToClock(hours.endMinute % MIDNIGHT),
    })),
  );
  const [nextKey, setNextKey] = useState(initial.length);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();

  const change = (key: number, part: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...part } : row)));

  function add(weekday: number) {
    setRows([...rows, { key: nextKey, weekday, start: "", end: "" }]);
    setNextKey(nextKey + 1);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const hours = rows.map(({ weekday, start, end }) => ({
      weekday,
      startMinute: clockToMinutes(start),
      endMinute: clockToMinutes(end) || MIDNIGHT,
    }));
    const { data, error } = await send<{ outsideHours: number }>("PUT", `/doctors/${doctorId}/working-hours`, { hours });
    setBusy(false);
    if (error) return setResult({ ok: false, text: Object.values(error.fields ?? {})[0] ?? error.message });
    const outside = data.outsideHours;
    const warning = outside > 0 ? ` ${outside} booked ${outside === 1 ? "visit is" : "visits are"} now outside them.` : "";
    setResult({ ok: true, text: `Hours saved.${warning}` });
  }

  return (
    <form className="hours" onSubmit={save}>
      {WEEKDAYS.map((name, index) => {
        const weekday = index + 1;
        const windows = rows.filter((row) => row.weekday === weekday);
        return (
          <fieldset key={name}>
            <legend>{name}</legend>
            {windows.length === 0 && <p className="quiet">Closed</p>}
            {windows.map((row, position) => (
              <div key={row.key} className="window">
                <input
                  type="time"
                  required
                  aria-label={`${name} opens, ${position + 1}`}
                  value={row.start}
                  onChange={(event) => change(row.key, { start: event.target.value })}
                />
                <span aria-hidden="true">to</span>
                <input
                  type="time"
                  required
                  aria-label={`${name} closes, ${position + 1}`}
                  value={row.end}
                  onChange={(event) => change(row.key, { end: event.target.value })}
                />
                <button
                  type="button"
                  className="link"
                  aria-label={`Remove ${name} hours ${position + 1}`}
                  onClick={() => setRows(rows.filter((item) => item.key !== row.key))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="link" aria-label={`Add hours on ${name}`} onClick={() => add(weekday)}>
              Add hours
            </button>
          </fieldset>
        );
      })}
      <p role={result?.ok === false ? "alert" : "status"} className={result?.ok === false ? "error" : "success"}>
        {result?.text}
      </p>
      <button type="submit" disabled={busy}>
        {busy ? "Saving" : "Save hours"}
      </button>
    </form>
  );
}
