import { DateTime } from "luxon";

/** The clinic's zone. All days, opening hours and displayed times use it. */
export const CLINIC_ZONE = "Europe/Belgrade";
export const BOOKING_DAYS = 90;

export type Hours = { weekday: number; startMinute: number; endMinute: number };
export type Range = { startsAt: Date; endsAt: Date };

const inZone = (instant: Date) => DateTime.fromJSDate(instant, { zone: CLINIC_ZONE }).setLocale("en-GB");
const isoDate = (day: DateTime) => day.toFormat("yyyy-MM-dd");

/** Midnight at the start of a local date, or undefined if it is not a real date. */
function parseDay(date: string): DateTime | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const day = DateTime.fromISO(date, { zone: CLINIC_ZONE });
  return day.isValid ? day : undefined;
}

export const isValidDate = (date: string) => parseDay(date) !== undefined;

function mustParseDay(date: string): DateTime {
  const day = parseDay(date);
  if (!day) throw new RangeError("Expected a real date as YYYY-MM-DD");
  return day;
}

export const localDate = (instant: Date) => isoDate(inZone(instant));
export const addDays = (date: string, days: number) => isoDate(mustParseDay(date).plus({ days }));
export const weekdayOf = (date: string): number => mustParseDay(date).weekday;

/** The instants at which a local date starts and ends. 23 or 25 hours apart when clocks change. */
export function dayBounds(date: string): Range {
  const day = mustParseDay(date);
  return { startsAt: day.toJSDate(), endsAt: day.plus({ days: 1 }).toJSDate() };
}

/**
 * The instant of a wall-clock minute on a date. A time skipped in spring moves
 * forward by the gap; a time that happens twice in autumn means the first one.
 */
function wallClock(date: string, minute: number): DateTime {
  const day = mustParseDay(date);
  if (minute === 1440) return day.plus({ days: 1 });
  const local = day.set({ hour: Math.floor(minute / 60), minute: minute % 60 });
  return local.getPossibleOffsets()[0] ?? local;
}

/** Free slots of one local date, in order. Length is counted in real minutes. */
export function freeSlots(input: {
  date: string;
  hours: Hours[];
  slotMinutes: number;
  busy: Range[];
  now: Date;
}): Range[] {
  const { date, hours, slotMinutes, busy, now } = input;
  const today = localDate(now);
  if (date < today || date > addDays(today, BOOKING_DAYS)) return [];

  const step = slotMinutes * 60_000;
  const weekday = weekdayOf(date);
  const slots: Range[] = [];
  for (const window of hours.filter((entry) => entry.weekday === weekday)) {
    const close = wallClock(date, window.endMinute).toMillis();
    for (let start = wallClock(date, window.startMinute).toMillis(); start + step <= close; start += step) {
      const end = start + step;
      const taken = busy.some((range) => range.startsAt.getTime() < end && range.endsAt.getTime() > start);
      if (start > now.getTime() && !taken) slots.push({ startsAt: new Date(start), endsAt: new Date(end) });
    }
  }
  return slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** True when the whole range lies inside one opening window of its local date. */
export function isInsideHours(range: Range, hours: Hours[]): boolean {
  const date = localDate(range.startsAt);
  return hours.some(
    (window) =>
      window.weekday === weekdayOf(date) &&
      wallClock(date, window.startMinute).toMillis() <= range.startsAt.getTime() &&
      wallClock(date, window.endMinute).toMillis() >= range.endsAt.getTime(),
  );
}

export const formatTime = (instant: Date) => inZone(instant).toFormat("HH:mm");
export const formatDay = (instant: Date) => inZone(instant).toFormat("cccc d LLLL yyyy");
export const formatDate = (date: string, format: string) => mustParseDay(date).setLocale("en-GB").toFormat(format);

export const minutesToClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function clockToMinutes(clock: string): number {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}
