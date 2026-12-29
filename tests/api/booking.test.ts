import { describe, expect, test } from "vitest";
import {
  appRole,
  bookAt,
  bookFirst,
  call,
  comingDate,
  doctorId,
  freeTimes,
  newPatient,
  owner,
  sendWebhook,
  signIn,
} from "./helpers.ts";
import { DEMO, DEMO_PASSWORD } from "../../scripts/seed.ts";

const petrov = await doctorId("Petrov");
const ilic = await doctorId("Ilić");

const activeAt = async (doctor: string, startsAt: string) => {
  const { rows } = await owner.query(
    "select count(*)::int as count from appointments where doctor_id = $1 and starts_at = $2 and status <> 'cancelled'",
    [doctor, startsAt],
  );
  return rows[0].count;
};

describe("no double booking (R4)", () => {
  test("20 patients ask for the same time at once: one 201, nineteen 409", async () => {
    const patients = await Promise.all(Array.from({ length: 20 }, newPatient));
    const [startsAt] = await freeTimes(petrov, comingDate(2, 2));
    const results = await Promise.all(patients.map(({ cookie }) => bookAt(cookie, petrov, startsAt!)));
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    const refused = results.filter((result) => result.status === 409);
    expect(refused).toHaveLength(19);
    expect(refused.every((result) => result.body.error.code === "slot_taken")).toBe(true);
    expect(await activeAt(petrov, startsAt!)).toBe(1);
  }, 60_000);

  test("the database alone refuses it: parallel overlapping inserts without any app code", async () => {
    const patients = await Promise.all(Array.from({ length: 12 }, newPatient));
    const base = Date.parse(`${comingDate(3, 3)}T03:00:00Z`);
    const barrier: (() => void)[] = [];
    const insert = async (patient: string, index: number) => {
      const db = await appRole.connect();
      try {
        await db.query("begin");
        await db.query("select set_config('app.role', 'patient', true), set_config('app.user_id', $1, true)", [patient]);
        // All transactions are open before the first insert.
        await new Promise<void>((resolve) => {
          barrier.push(resolve);
          if (barrier.length === patients.length) barrier.forEach((open) => open());
        });
        // Different start times that all overlap 03:20
        const start = new Date(base + index * 60_000);
        await db.query(
          `insert into appointments (doctor_id, patient_id, starts_at, ends_at, price_cents, reason)
           values ($1, $2, $3, $3::timestamptz + interval '30 minutes', 100, 'x')`,
          [petrov, patient, start],
        );
        await db.query("commit");
        return "stored";
      } catch (error) {
        await db.query("rollback");
        return (error as { code: string }).code;
      } finally {
        db.release();
      }
    };
    const results = await Promise.all(patients.map(({ id }, index) => insert(id, index)));
    expect(results.filter((result) => result === "stored")).toHaveLength(1);
    // 23P01: exclusion constraint. 40P01: two inserts waited on each other and one was stopped.
    expect(results.filter((result) => result !== "stored" && !["23P01", "40P01"].includes(result))).toEqual([]);
  }, 60_000);

  test("back-to-back visits are allowed", async () => {
    const patient = await newPatient();
    const times = await freeTimes(petrov, comingDate(4, 2));
    expect((await bookAt(patient.cookie, petrov, times[0]!)).status).toBe(201);
    expect((await bookAt(patient.cookie, petrov, times[1]!)).status).toBe(201);
  });

  test("a patient cannot be with two doctors at once", async () => {
    const patient = await newPatient();
    const date = comingDate(1, 3);
    await bookAt(patient.cookie, petrov, `${date}T09:00:00Z`);
    const second = await bookAt(patient.cookie, ilic, `${date}T09:00:00Z`);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("patient_busy");
  });
});

describe("booking", () => {
  test("a booked time disappears, and comes back after cancelling", async () => {
    const patient = await newPatient();
    const date = comingDate(5, 2);
    const appointment = await bookFirst(patient.cookie, petrov, date);
    expect(appointment).toMatchObject({ status: "pending_payment", priceCents: 3500, paymentStatus: null });
    expect(await freeTimes(petrov, date)).not.toContain(appointment.startsAt);

    const cancelled = await call("POST", `/api/appointments/${appointment.id}/cancel`, { cookie: patient.cookie });
    expect(cancelled.body.appointment.status).toBe("cancelled");
    expect(await freeTimes(petrov, date)).toContain(appointment.startsAt);

    const again = await call("POST", `/api/appointments/${appointment.id}/cancel`, { cookie: patient.cookie });
    expect(again.status).toBe(409);
  });

  test("an expired hold is free again, and the next patient gets the time (R6)", async () => {
    const [first, second] = [await newPatient(), await newPatient()];
    const date = comingDate(5, 3);
    const appointment = await bookFirst(first.cookie, petrov, date);
    expect((await bookAt(second.cookie, petrov, appointment.startsAt)).status).toBe(409);

    await owner.query("update appointments set hold_expires_at = now() - interval '1 second' where id = $1", [
      appointment.id,
    ]);
    expect(await freeTimes(petrov, date)).toContain(appointment.startsAt);
    const own = await call("GET", `/api/appointments/${appointment.id}`, { cookie: first.cookie });
    expect(own.body.appointment.status).toBe("expired");
    expect((await call("POST", `/api/appointments/${appointment.id}/payment`, { cookie: first.cookie })).status).toBe(409);

    expect((await bookAt(second.cookie, petrov, appointment.startsAt)).status).toBe(201);
    const after = await call("GET", `/api/appointments/${appointment.id}`, { cookie: first.cookie });
    expect(after.body.appointment.status).toBe("cancelled");
  });

  test("times off the grid, outside hours, in the past or too far ahead are refused", async () => {
    const patient = await newPatient();
    const date = comingDate(1, 2);
    for (const startsAt of [
      `${date}T09:07:00Z`,
      `${date}T02:00:00Z`,
      `${comingDate(7)}T09:00:00Z`,
      "2020-01-06T09:00:00Z",
      "2099-01-05T09:00:00Z",
    ]) {
      const result = await bookAt(patient.cookie, petrov, startsAt);
      expect([startsAt, result.status, result.body.error.code]).toEqual([startsAt, 422, "not_a_slot"]);
    }
  });

  test("a visit that has started cannot be cancelled", async () => {
    const patient = await newPatient();
    const { rows } = await owner.query(
      `insert into appointments (doctor_id, patient_id, starts_at, ends_at, status, price_cents, reason)
       values ($1, $2, now() - interval '5 minutes', now() - interval '1 minute', 'confirmed', 100, 'x') returning id`,
      [petrov, patient.id],
    );
    const result = await call("POST", `/api/appointments/${rows[0].id}/cancel`, { cookie: patient.cookie });
    expect([result.status, result.body.error.code]).toEqual([409, "not_cancellable"]);
  });
});

describe("working hours (R10)", () => {
  test("an administrator changes them; slots follow and stranded visits are counted", async () => {
    const admin = await signIn(DEMO.admin, DEMO_PASSWORD);
    const patient = await newPatient();
    const path = `/api/doctors/${ilic}/working-hours`;
    const before = (await call("GET", path)).body.hours;
    const saturday = comingDate(6, 2);
    await bookFirst(patient.cookie, ilic, saturday);

    const hours = before.filter((entry: { weekday: number }) => entry.weekday !== 6);
    const result = await call("PUT", path, { cookie: admin, body: { hours } });
    expect(result.status).toBe(200);
    expect(result.body.outsideHours).toBe(1);
    expect(await freeTimes(ilic, saturday)).toEqual([]);

    await call("PUT", path, { cookie: admin, body: { hours: before } });
    expect((await call("GET", path)).body.hours).toEqual(before);
  });

  test("overlapping or reversed hours are refused", async () => {
    const admin = await signIn(DEMO.admin, DEMO_PASSWORD);
    for (const hours of [
      [
        { weekday: 1, startMinute: 480, endMinute: 720 },
        { weekday: 1, startMinute: 700, endMinute: 800 },
      ],
      [{ weekday: 1, startMinute: 720, endMinute: 480 }],
      [{ weekday: 8, startMinute: 0, endMinute: 10 }],
    ]) {
      const result = await call("PUT", `/api/doctors/${ilic}/working-hours`, { cookie: admin, body: { hours } });
      expect(result.status).toBe(422);
    }
  });
});

test("cancelling a paid visit makes a refund due (R7)", async () => {
  const patient = await newPatient();
  const appointment = await bookFirst(patient.cookie, petrov, comingDate(2, 3));
  const { rows } = await owner.query(
    "insert into payments (appointment_id, amount_cents) values ($1, $2) returning id",
    [appointment.id, appointment.priceCents],
  );
  await sendWebhook({
    id: `evt_${appointment.id}`,
    type: "payment.succeeded",
    data: { reference: rows[0].id, amountCents: 3500, currency: "EUR" },
  });
  const result = await call("POST", `/api/appointments/${appointment.id}/cancel`, { cookie: patient.cookie });
  expect(result.body.appointment).toMatchObject({ status: "cancelled", paymentStatus: "refund_due" });
});
