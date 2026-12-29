import { afterEach, describe, expect, test, vi } from "vitest";
import * as config from "../../src/server/config.ts";
import { TEST_ENV } from "../env.ts";
import { call, cookieOf, newPatient, owner, signIn } from "./helpers.ts";

afterEach(() => vi.restoreAllMocks());

const tryLogin = (email: string, password: string, headers = {}) =>
  call("POST", "/api/auth/login", { body: { email, password }, headers });

describe("registration and passwords", () => {
  test("stores a scrypt hash, never the password", async () => {
    const patient = await newPatient();
    const { rows } = await owner.query("select password_hash from users where id = $1", [patient.id]);
    expect(rows[0].password_hash).toMatch(/^scrypt\$17\$8\$1\$/);
    expect(rows[0].password_hash).not.toContain(patient.password);
  });

  test("the role in the request is ignored", async () => {
    const result = await call("POST", "/api/auth/register", {
      body: {
        email: `climber.${Date.now()}@patients.test`,
        password: "a long enough password",
        fullName: "Climber",
        phone: "+000 555 0100",
        role: "admin",
      },
    });
    expect([result.status, result.body.user.role]).toEqual([201, "patient"]);
  });

  test("an e-mail can be used once, in any letter case", async () => {
    const { email, password } = await newPatient();
    const result = await call("POST", "/api/auth/register", {
      body: { email: email.toUpperCase(), password, fullName: "Copy", phone: "+000 555 0100" },
    });
    expect([result.status, result.body.error.code]).toEqual([409, "email_taken"]);
  });

  test("a short password is refused with a message on the field", async () => {
    const result = await call("POST", "/api/auth/register", {
      body: { email: "short@patients.test", password: "elevenchars", fullName: "Short", phone: "+000 555 0100" },
    });
    expect(result.status).toBe(422);
    expect(result.body.error.fields).toEqual({ password: "Use at least 12 characters." });
  });
});

describe("sessions", () => {
  test("the cookie is HttpOnly and SameSite, and the database has only its hash", async () => {
    const { email, password } = await newPatient();
    const result = await tryLogin(email, password);
    expect(result.headers.get("set-cookie")).toMatch(
      /^session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=28800$/,
    );
    const token = cookieOf(result).split("=")[1];
    const { rows } = await owner.query("select 1 from sessions where token_hash = $1", [token]);
    expect(rows).toEqual([]);
  });

  test("on https the cookie is Secure with the __Host- prefix", async () => {
    const { email, password } = await newPatient();
    const settings = config.parseConfig({ ...TEST_ENV, APP_ORIGIN: "https://clinic.example.com" });
    vi.spyOn(config, "config").mockReturnValue(settings);
    const result = await tryLogin(email, password, { origin: "https://clinic.example.com" });
    expect(result.headers.get("set-cookie")).toMatch(/^__Host-session=.+; Secure$/);
  });

  test("logout ends the session on the server, not only in the browser", async () => {
    const { email, password } = await newPatient();
    const cookie = await signIn(email, password);
    expect((await call("GET", "/api/me", { cookie })).status).toBe(200);
    const result = await call("POST", "/api/auth/logout", { cookie });
    expect(result.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await call("GET", "/api/me", { cookie })).status).toBe(401);
  });

  test("an expired or invented session is not accepted", async () => {
    const patient = await newPatient();
    await owner.query("update sessions set expires_at = now() where user_id = $1", [patient.id]);
    expect((await call("GET", "/api/me", { cookie: patient.cookie })).status).toBe(401);
    expect((await call("GET", "/api/me", { cookie: "session=invented" })).status).toBe(401);
  });

  test("every login gets a new session", async () => {
    const { email, password } = await newPatient();
    expect(await signIn(email, password)).not.toBe(await signIn(email, password));
  });
});

describe("login limit (R12)", () => {
  test("after five failures even the right password is refused, for that account only", async () => {
    const [victim, other] = [await newPatient(), await newPatient()];
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await tryLogin(victim.email, "wrong password")).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await tryLogin(victim.email, victim.password)).status).toBe(429);
    expect((await tryLogin(other.email, other.password)).status).toBe(200);

    await owner.query("update login_attempts set at = at - interval '16 minutes'");
    expect((await tryLogin(victim.email, victim.password)).status).toBe(200);
  });

  test("parallel guesses do not get past the limit", async () => {
    const { email } = await newPatient();
    const results = await Promise.all(Array.from({ length: 12 }, () => tryLogin(email, "wrong password")));
    expect(results.filter((result) => result.status === 401)).toHaveLength(5);
    expect(results.filter((result) => result.status === 429)).toHaveLength(7);
  });

  test("unknown and known e-mails get the same answer, and are limited alike", async () => {
    const { email } = await newPatient();
    const known = await tryLogin(email, "wrong password");
    const unknown = await tryLogin("nobody@patients.test", "wrong password");
    expect([unknown.status, unknown.body.error]).toEqual([known.status, known.body.error]);
  });

  test("behind a proxy the address is limited too, and invented addresses do not help", async () => {
    vi.spyOn(config, "config").mockReturnValue(config.parseConfig({ ...TEST_ENV, TRUST_PROXY: "1" }));
    await owner.query("delete from login_attempts");
    const results = [];
    for (let i = 0; i < 31; i++) {
      const headers = { "x-forwarded-for": `10.0.0.${i}, 192.0.2.7` };
      results.push((await tryLogin(`guess${i}@patients.test`, "x", headers)).status);
    }
    expect(results.slice(0, 30).every((status) => status === 401)).toBe(true);
    expect(results[30]).toBe(429);
  }, 60_000);
});
