import { describe, expect, test, vi } from "vitest";
import * as log from "../../src/server/log.ts";
import { ROUTES, call, comingDate, doctorId, freeTimes, newPatient, owner } from "./helpers.ts";

const petrov = await doctorId("Petrov");
const [freeStart] = await freeTimes(petrov, comingDate(4, 6));

describe("cross-site requests (CSRF)", () => {
  test("every POST and PUT except the webhook refuses a missing or foreign Origin", async () => {
    const { cookie } = await newPatient();
    const writes = ROUTES.filter(([method, pattern]) => method !== "GET" && !pattern.includes("webhooks"));
    expect(writes).toHaveLength(7);
    for (const [method, pattern] of writes) {
      for (const origin of ["", "null", "https://evil.example.com", "http://127.0.0.1:4340.evil.example.com"]) {
        const result = await call(method, pattern.replace(":id", petrov), { cookie, body: {}, headers: { origin } });
        expect([pattern, origin, result.status, result.body.error.code]).toEqual([pattern, origin, 403, "wrong_origin"]);
      }
    }
    expect((await call("GET", "/api/me", { cookie })).status).toBe(200); // still signed in
  });
});

describe("wrong input gives a clear 4xx, never a 500", () => {
  // Correct on its own (see the last test here), so each case fails only for its own reason.
  const good = { doctorId: petrov, startsAt: freeStart, reason: "x" };
  const bad: [string, unknown, number][] = [
    ["broken JSON", "{oops", 400],
    ["an array", [], 422],
    ["null", null, 422],
    ["nothing filled in", {}, 422],
    ["a number as id", { ...good, doctorId: 5 }, 422],
    ["SQL in the id", { ...good, doctorId: "x'; drop table users; --" }, 422],
    ["a date without a zone", { ...good, startsAt: "2027-06-01T08:00:00" }, 422],
    ["not a date", { ...good, startsAt: "soon" }, 422],
    ["a blank reason", { ...good, reason: "   " }, 422],
    ["a long reason", { ...good, reason: "x".repeat(501) }, 422],
    ["a huge body", { ...good, reason: "x".repeat(20_000) }, 413],
    ["an unknown doctor", { ...good, doctorId: crypto.randomUUID() }, 404],
    ["a NUL character", { ...good, reason: "a\u0000b" }, 422],
  ];

  test.each(bad)("booking with %s", async (_name, body, status) => {
    const { cookie } = await newPatient();
    const result = await call("POST", "/api/appointments", { cookie, body });
    expect([result.status, result.headers.get("x-request-id")]).toEqual([status, expect.any(String)]);
  });

  test("a form post is refused", async () => {
    const result = await call("POST", "/api/auth/login", {
      body: "email=a&password=b",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(result.status).toBe(415);
  });

  test("bad ids and dates in the address", async () => {
    expect((await call("GET", "/api/doctors/1/slots?date=2027-06-01")).status).toBe(404);
    for (const query of ["", "?date=", "?date=2027-02-30", "?date=' or 1=1"]) {
      expect((await call("GET", `/api/doctors/${petrov}/slots${query}`)).status).toBe(422);
    }
  });

  test("quotes and markup are stored as plain text", async () => {
    const { cookie, id } = await newPatient();
    const reason = `<script>alert(1)</script> '); delete from users; --`;
    const { rows } = await owner.query("select count(*)::int as count from users");
    const result = await call("POST", "/api/appointments", {
      cookie,
      body: { ...good, reason },
    });
    expect(result.body.appointment.reason).toBe(reason);
    expect((await owner.query("select count(*)::int as count from users")).rows).toEqual(rows);
    expect((await owner.query("select 1 from users where id = $1", [id])).rowCount).toBe(1);
  });
});

describe("failures and logging", () => {
  test("an unexpected error gives a plain 500; the details are only in the log", async () => {
    const lines = vi.spyOn(log, "log");
    await owner.query("alter table doctors rename to doctors_gone");
    let result;
    let health;
    try {
      result = await call("GET", "/api/doctors");
      health = await call("GET", "/api/health");
    } finally {
      await owner.query("alter table doctors_gone rename to doctors");
    }
    expect(result.status).toBe(500);
    expect(result.body).toEqual({
      error: { code: "internal", message: "Something went wrong on our side." },
      requestId: result.headers.get("x-request-id"),
    });
    expect(lines).toHaveBeenCalledWith(
      "error",
      "unhandled_error",
      expect.objectContaining({ requestId: result.body.requestId, message: expect.stringContaining("doctors") }),
    );
    expect([health.status, health.body.status]).toEqual([503, "failing"]);
    expect((await call("GET", "/api/health")).body).toEqual({ status: "ok", database: "ok" });
    lines.mockRestore();
  });

  test("logs hold no e-mail, password or token", async () => {
    const written: string[] = [];
    const capture = (chunk: string | Uint8Array) => (written.push(String(chunk)), true);
    const spies = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, "write").mockImplementation(capture));
    const patient = await newPatient();
    await call("POST", "/api/auth/login", { body: { email: patient.email, password: "wrong password" } });
    spies.forEach((spy) => spy.mockRestore());

    const text = written.join("");
    expect(text).toContain('"event":"login_failed"');
    expect(text).toContain('"path":"/api/auth/register"');
    for (const secret of [patient.email, patient.password, "wrong password", patient.cookie.split("=")[1]!]) {
      expect(text).not.toContain(secret);
    }
  });
});
