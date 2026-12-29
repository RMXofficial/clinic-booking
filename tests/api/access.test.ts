import type pg from "pg";
import { describe, expect, test } from "vitest";
import { DEMO, DEMO_PASSWORD } from "../../scripts/seed.ts";
import {
  ROUTES,
  appRole,
  bookFirst,
  call,
  comingDate,
  doctorId,
  freeTimes,
  newPatient,
  owner,
  signIn,
} from "./helpers.ts";

const petrov = await doctorId("Petrov");
const weber = await doctorId("Weber");
const alice = await newPatient();
const bob = await newPatient();
const admin = await signIn(DEMO.admin, DEMO_PASSWORD);
const drPetrov = await signIn(DEMO.doctor, DEMO_PASSWORD);
const drWeber = await signIn("dr.weber@linden.test", DEMO_PASSWORD);
const visit = await bookFirst(alice.cookie, petrov, comingDate(1, 4));
const visitPath = `/api/appointments/${visit.id}`;

const ids = async (cookie: string) =>
  (await call("GET", "/api/appointments", { cookie })).body.appointments.map((item: { id: string }) => item.id);

describe("roles, checked on the server (R9)", () => {
  test("without a session every private route answers 401", async () => {
    const open = ["/api/auth/", "/api/doctors", "/api/webhooks", "/api/health"];
    const isPrivate = (method: string, path: string) =>
      method === "PUT" || !open.some((prefix) => path.startsWith(prefix));
    const checked: string[] = [];
    for (const [method, pattern] of ROUTES.filter(([method, pattern]) => isPrivate(method, pattern))) {
      const result = await call(method, pattern.replace(":id", visit.id), method === "GET" ? {} : { body: {} });
      expect([pattern, result.status]).toEqual([pattern, 401]);
      checked.push(pattern);
    }
    expect(checked).toHaveLength(7);
  });

  test("another patient cannot see, cancel or pay for a visit, and cannot tell that it exists", async () => {
    const missing = await call("GET", `/api/appointments/${crypto.randomUUID()}`, { cookie: bob.cookie });
    for (const [method, path] of [["GET", visitPath], ["POST", `${visitPath}/cancel`], ["POST", `${visitPath}/payment`]]) {
      const result = await call(method!, path!, { cookie: bob.cookie });
      expect(result.status).toBe(404);
      expect(result.body.error).toEqual(missing.body.error);
    }
    expect(await ids(bob.cookie)).toEqual([]);
    expect(await ids(alice.cookie)).toEqual([visit.id]);
  });

  test("a doctor sees only the own schedule, without payment details", async () => {
    expect(await ids(drPetrov)).toContain(visit.id);
    expect(await ids(drWeber)).not.toContain(visit.id);
    expect((await call("GET", visitPath, { cookie: drWeber })).status).toBe(404);
    const own = await call("GET", visitPath, { cookie: drPetrov });
    expect(own.body.appointment).toMatchObject({ reason: "Check-up", patientPhone: "+000 555 0199", paymentStatus: null });
  });

  test("only patients book and pay; doctors do not cancel; only administrators change hours", async () => {
    const [startsAt] = await freeTimes(petrov, comingDate(1, 5));
    const booking = { doctorId: petrov, startsAt, reason: "x" };
    const hours = { hours: [] };
    const statuses = [
      await call("POST", "/api/appointments", { cookie: admin, body: booking }),
      await call("POST", "/api/appointments", { cookie: drPetrov, body: booking }),
      await call("POST", `${visitPath}/payment`, { cookie: admin }),
      await call("POST", `${visitPath}/cancel`, { cookie: drPetrov }),
      await call("PUT", `/api/doctors/${petrov}/working-hours`, { cookie: alice.cookie, body: hours }),
      await call("PUT", `/api/doctors/${petrov}/working-hours`, { cookie: drPetrov, body: hours }),
    ].map((result) => result.status);
    expect(statuses).toEqual([403, 403, 403, 403, 403, 403]);
  });

  test("an administrator sees all visits and can cancel one", async () => {
    const other = await bookFirst(bob.cookie, weber, comingDate(2, 4));
    expect(await ids(admin)).toEqual(expect.arrayContaining([visit.id, other.id]));
    const result = await call("POST", `/api/appointments/${other.id}/cancel`, { cookie: admin });
    expect(result.body.appointment.status).toBe("cancelled");
  });

  test("a patient cannot book in someone else's name or set the price", async () => {
    const [startsAt] = await freeTimes(weber, comingDate(4, 4));
    const result = await call("POST", "/api/appointments", {
      cookie: bob.cookie,
      body: { doctorId: weber, startsAt, reason: "x", patientId: alice.id, priceCents: 1, status: "confirmed" },
    });
    expect(result.body.appointment).toMatchObject({ priceCents: 7000, status: "pending_payment" });
    const { rows } = await owner.query("select patient_id from appointments where id = $1", [result.body.appointment.id]);
    expect(rows[0].patient_id).toBe(bob.id);
  });

  test("the public slot list says nothing about who booked", async () => {
    const result = await call("GET", `/api/doctors/${petrov}/slots?date=${comingDate(1, 4)}`);
    expect(Object.keys(result.body)).toEqual(["date", "slots"]);
    expect(Object.keys(result.body.slots[0])).toEqual(["startsAt", "endsAt"]);
  });
});

describe("row-level security, tested in plain SQL as the app's own role", () => {
  async function as<T>(role: string, id: string, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
    const db = await appRole.connect();
    try {
      await db.query("begin");
      await db.query("select set_config('app.role', $1, true), set_config('app.user_id', $2, true)", [role, id]);
      return await work(db);
    } finally {
      await db.query("rollback");
      db.release();
    }
  }
  const count = async (db: pg.PoolClient, table: string) => (await db.query(`select 1 from ${table}`)).rowCount;

  test("with no actor set, private tables look empty", async () => {
    for (const table of ["users", "patients", "sessions", "appointments", "payments", "webhook_events"]) {
      expect([table, (await appRole.query(`select 1 from ${table}`)).rowCount]).toEqual([table, 0]);
    }
  });

  test("select without a WHERE returns only the patient's own rows", async () => {
    await as("patient", alice.id, async (db) => {
      const { rows } = await db.query("select distinct patient_id from appointments");
      expect(rows).toEqual([{ patient_id: alice.id }]);
      expect(await count(db, "patients")).toBe(1);
      expect(await count(db, "users")).toBe(0);
      expect(await count(db, "sessions")).toBe(0);
    });
  });

  test("a doctor sees only patients with an appointment there", async () => {
    await as("doctor", weber, async (db) => {
      const { rows } = await db.query("select id from patients where id = any($1)", [[alice.id, bob.id]]);
      expect(rows).toEqual([{ id: bob.id }]);
    });
  });

  test("a patient cannot confirm a visit, book for others, or touch prices and hours", async () => {
    const attempts: [string, unknown[]][] = [
      ["update appointments set status = 'confirmed' where id = $1", [visit.id]],
      ["update appointments set price_cents = 1 where id = $1", [visit.id]],
      ["update payments set status = 'paid' where amount_cents < $1", [0]],
      ["insert into working_hours (doctor_id, weekday, start_minute, end_minute) values ($1, 7, 0, 10)", [petrov]],
      [
        `insert into appointments (doctor_id, patient_id, starts_at, ends_at, price_cents, reason)
         values ($1, $2, now() + interval '1 day', now() + interval '2 days', 1, 'x')`,
        [petrov, bob.id],
      ],
    ];
    const outcomes = [];
    for (const [sql, values] of attempts) {
      outcomes.push(
        await as("patient", alice.id, async (db) => (await db.query(sql, values)).rowCount).catch(
          (error: { code: string }) => error.code,
        ),
      );
    }
    // 42501: not allowed. 0: the row is invisible to an update.
    expect(outcomes).toEqual(["42501", "42501", 0, "42501", "42501"]);
  });

  test("the app's role cannot switch the policies off", async () => {
    const { rows } = await owner.query("select rolsuper, rolbypassrls from pg_roles where rolname = 'clinic_app'");
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
    await expect(appRole.query("alter table appointments disable row level security")).rejects.toThrow(/owner/);
    const { rows: open } = await owner.query(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
       and not relrowsecurity order by 1`,
    );
    // Holds only file names, and the app's role has no access to it.
    expect(open).toEqual([{ relname: "schema_migrations" }]);
    await expect(appRole.query("select * from schema_migrations")).rejects.toThrow(/permission denied/);
  });
});
