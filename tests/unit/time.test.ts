import { describe, expect, test } from "vitest";
import { clockToMinutes, minutesToClock } from "../../src/lib/clock.ts";
import {
  addDays,
  dayBounds,
  formatTime,
  freeSlots,
  isInsideHours,
  isValidDate,
  localDate,
  weekdayOf,
} from "../../src/lib/time.ts";

const HOUR = 3_600_000;
const everyDay = (startMinute: number, endMinute: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute, endMinute }));
const starts = (input: Partial<Parameters<typeof freeSlots>[0]> & { date: string }) =>
  freeSlots({ hours: everyDay(480, 600), slotMinutes: 30, busy: [], now: new Date("2027-03-20T00:00:00Z"), ...input })
    // UTC, so that a wrong offset is visible
    .map((slot) => slot.startsAt.toISOString().slice(0, 16));

describe("daylight saving time in Europe/Belgrade, 2027", () => {
  test("08:00 on the wall is one UTC hour earlier after the spring change", () => {
    expect(starts({ date: "2027-03-27" })[0]).toBe("2027-03-27T07:00"); // Saturday, UTC+1
    expect(starts({ date: "2027-03-28" })[0]).toBe("2027-03-28T06:00"); // Sunday, UTC+2
  });

  test("and one hour later after the autumn change", () => {
    const now = new Date("2027-10-20T00:00:00Z");
    expect(starts({ date: "2027-10-30", now })[0]).toBe("2027-10-30T06:00");
    expect(starts({ date: "2027-10-31", now })[0]).toBe("2027-10-31T07:00");
  });

  test("the days are 23 and 25 hours long", () => {
    const length = (date: string) => {
      const { startsAt, endsAt } = dayBounds(date);
      return (endsAt.getTime() - startsAt.getTime()) / HOUR;
    };
    expect([length("2027-03-27"), length("2027-03-28"), length("2027-10-31")]).toEqual([24, 23, 25]);
  });

  test("opening hours across the spring gap lose an hour, with no repeated or invented slot", () => {
    // 01:00 to 04:00 on the wall, but 02:00 to 03:00 does not exist
    expect(starts({ date: "2027-03-28", hours: everyDay(60, 240), slotMinutes: 60 })).toEqual([
      "2027-03-28T00:00",
      "2027-03-28T01:00",
    ]);
  });

  test("opening hours across the autumn change gain an hour", () => {
    const now = new Date("2027-10-20T00:00:00Z");
    expect(starts({ date: "2027-10-31", now, hours: everyDay(60, 240), slotMinutes: 60 })).toEqual([
      "2027-10-30T23:00",
      "2027-10-31T00:00",
      "2027-10-31T01:00",
      "2027-10-31T02:00",
    ]);
  });

  test("an opening time inside the gap moves forward; an ambiguous one is the first", () => {
    expect(starts({ date: "2027-03-28", hours: everyDay(150, 240), slotMinutes: 30 })).toEqual(["2027-03-28T01:30"]);
    const now = new Date("2027-10-20T00:00:00Z");
    expect(starts({ date: "2027-10-31", now, hours: everyDay(150, 180), slotMinutes: 60 })[0]).toBe("2027-10-31T00:30");
  });
});

describe("free slots", () => {
  const date = "2027-03-22";

  test("fill the window and drop a last piece that is too short", () => {
    expect(starts({ date, slotMinutes: 45 })).toEqual(["2027-03-22T07:00", "2027-03-22T07:45"]);
  });

  test("skip busy times, and allow back-to-back visits", () => {
    const busy = [{ startsAt: new Date("2027-03-22T07:30Z"), endsAt: new Date("2027-03-22T08:00Z") }];
    expect(starts({ date, busy })).toEqual(["2027-03-22T07:00", "2027-03-22T08:00", "2027-03-22T08:30"]);
  });

  test("skip times that have passed, including the one starting now", () => {
    expect(starts({ date, now: new Date("2027-03-22T08:00:00Z") })).toEqual(["2027-03-22T08:30"]);
  });

  test("none in the past, beyond 90 days or on a closed weekday", () => {
    const now = new Date("2027-03-20T00:00:00Z");
    expect(starts({ date: "2027-03-19" })).toEqual([]);
    expect(starts({ date: addDays(localDate(now), 90) })).not.toEqual([]);
    expect(starts({ date: addDays(localDate(now), 91) })).toEqual([]);
    expect(starts({ date, hours: [{ weekday: 2, startMinute: 480, endMinute: 600 }] })).toEqual([]);
  });

  test("a window may run to midnight", () => {
    expect(starts({ date, hours: everyDay(1380, 1440) })).toEqual(["2027-03-22T22:00", "2027-03-22T22:30"]);
  });
});

test("dates near midnight belong to the clinic's day", () => {
  expect(localDate(new Date("2027-07-01T22:30:00Z"))).toBe("2027-07-02");
  expect(formatTime(new Date("2027-07-01T22:30:00Z"))).toBe("00:30");
  expect(weekdayOf("2027-03-28")).toBe(7);
});

test("only real dates are valid", () => {
  expect(["2027-02-29", "2027-13-01", "27-01-01", "", "2027-01-01T00:00"].filter(isValidDate)).toEqual([]);
  expect(isValidDate("2028-02-29")).toBe(true);
});

test("isInsideHours needs the whole visit inside one window", () => {
  const hours = everyDay(480, 720);
  const visit = (from: string, to: string) => ({ startsAt: new Date(from), endsAt: new Date(to) });
  expect(isInsideHours(visit("2027-03-22T10:30Z", "2027-03-22T11:00Z"), hours)).toBe(true);
  expect(isInsideHours(visit("2027-03-22T10:45Z", "2027-03-22T11:15Z"), hours)).toBe(false);
});

test("clock text and minutes convert both ways", () => {
  expect(minutesToClock(485)).toBe("08:05");
  expect(clockToMinutes("08:05")).toBe(485);
});
