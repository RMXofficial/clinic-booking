import pg from "pg";
import { afterAll } from "vitest";
import * as appointmentCancel from "../../src/app/api/appointments/[id]/cancel/route.ts";
import * as appointmentPayment from "../../src/app/api/appointments/[id]/payment/route.ts";
import * as appointment from "../../src/app/api/appointments/[id]/route.ts";
import * as appointments from "../../src/app/api/appointments/route.ts";
import * as authLogin from "../../src/app/api/auth/login/route.ts";
import * as authLogout from "../../src/app/api/auth/logout/route.ts";
import * as authRegister from "../../src/app/api/auth/register/route.ts";
import * as workingHours from "../../src/app/api/doctors/[id]/working-hours/route.ts";
import * as slots from "../../src/app/api/doctors/[id]/slots/route.ts";
import * as doctors from "../../src/app/api/doctors/route.ts";
import * as health from "../../src/app/api/health/route.ts";
import * as me from "../../src/app/api/me/route.ts";
import * as webhook from "../../src/app/api/webhooks/payments/route.ts";
import { addDays, localDate, weekdayOf } from "../../src/lib/time.ts";
import { closePool } from "../../src/server/db.ts";
import { signPayload } from "../../src/server/payments.ts";
import { TEST_ENV } from "../env.ts";

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

export const ROUTES: [method: string, pattern: string, handler: Handler][] = [
  ["POST", "/api/auth/register", authRegister.POST],
  ["POST", "/api/auth/login", authLogin.POST],
  ["POST", "/api/auth/logout", authLogout.POST],
  ["GET", "/api/me", me.GET],
  ["GET", "/api/doctors", doctors.GET],
  ["GET", "/api/doctors/:id/slots", slots.GET],
  ["GET", "/api/doctors/:id/working-hours", workingHours.GET],
  ["PUT", "/api/doctors/:id/working-hours", workingHours.PUT],
  ["GET", "/api/appointments", appointments.GET],
  ["POST", "/api/appointments", appointments.POST],
  ["GET", "/api/appointments/:id", appointment.GET],
  ["POST", "/api/appointments/:id/cancel", appointmentCancel.POST],
  ["POST", "/api/appointments/:id/payment", appointmentPayment.POST],
  ["POST", "/api/webhooks/payments", webhook.POST],
  ["GET", "/api/health", health.GET],
];

type Options = { cookie?: string; body?: unknown; headers?: Record<string, string> };
export type Result = { status: number; body: any; headers: Headers };

/** Sends a request through the real route handler, as the app's own page would. */
export async function call(method: string, path: string, options: Options = {}): Promise<Result> {
  const url = new URL(path, TEST_ENV.APP_ORIGIN);
  for (const [routeMethod, pattern, handler] of ROUTES) {
    const match = new RegExp(`^${pattern.replace(":id", "(?<id>[^/]+)")}$`).exec(url.pathname);
    if (routeMethod !== method || !match) continue;
    const { body } = options;
    const headers = new Headers({
      ...(method === "GET" ? {} : { origin: TEST_ENV.APP_ORIGIN }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...options.headers,
    });
    const request = new Request(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const response = await handler(request, {
      // As Next does: undefined for a path without parameters
      params: Promise.resolve((match.groups ? { ...match.groups } : undefined) as Record<string, string>),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
  }
  throw new Error(`No route for ${method} ${path}`);
}

export const cookieOf = (result: Result) => (result.headers.get("set-cookie") ?? "").split(";")[0]!;

export async function signIn(email: string, password: string): Promise<string> {
  const result = await call("POST", "/api/auth/login", { body: { email, password } });
  if (result.status !== 200) throw new Error(`Login failed: ${result.status}`);
  return cookieOf(result);
}

let counter = 0;
export async function newPatient(): Promise<{ cookie: string; id: string; email: string; password: string }> {
  const email = `patient${++counter}.${Date.now()}@patients.test`;
  const password = "a long enough password";
  const result = await call("POST", "/api/auth/register", {
    body: { email, password, fullName: `Patient ${counter}`, phone: "+000 555 0199" },
  });
  if (result.status !== 201) throw new Error(`Registration failed: ${JSON.stringify(result.body)}`);
  return { cookie: cookieOf(result), id: result.body.user.id, email, password };
}

/** The n-th coming date with this weekday, always in the future. */
export function comingDate(weekday: number, nth = 1): string {
  let date = addDays(localDate(new Date()), 1);
  while (weekdayOf(date) !== weekday) date = addDays(date, 1);
  return addDays(date, 7 * (nth - 1));
}

export async function doctorId(name: string): Promise<string> {
  const { body } = await call("GET", "/api/doctors");
  return body.doctors.find((doctor: { name: string }) => doctor.name.includes(name)).id;
}

export async function freeTimes(doctor: string, date: string): Promise<string[]> {
  const { body } = await call("GET", `/api/doctors/${doctor}/slots?date=${date}`);
  return body.slots.map((slot: { startsAt: string }) => slot.startsAt);
}

export const bookAt = (cookie: string, doctor: string, startsAt: string) =>
  call("POST", "/api/appointments", { cookie, body: { doctorId: doctor, startsAt, reason: "Check-up" } });

/** Books the first free time on a date and returns the appointment. */
export async function bookFirst(cookie: string, doctor: string, date: string) {
  const [startsAt] = await freeTimes(doctor, date);
  const result = await bookAt(cookie, doctor, startsAt!);
  if (result.status !== 201) throw new Error(`Booking failed: ${JSON.stringify(result.body)}`);
  return result.body.appointment;
}

export function sendWebhook(event: unknown, change: { secret?: string; ageSeconds?: number; payload?: string } = {}) {
  const payload = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000) - (change.ageSeconds ?? 0);
  const signature = signPayload(payload, timestamp, change.secret ?? TEST_ENV.PAYMENT_WEBHOOK_SECRET);
  return call("POST", "/api/webhooks/payments", {
    body: change.payload ?? payload,
    headers: { origin: "", "payment-signature": `t=${timestamp},v1=${signature}` },
  });
}

/** Direct access as the owner, to arrange and inspect. */
export const owner = new pg.Pool({ connectionString: TEST_ENV.DATABASE_ADMIN_URL, max: 2 });
/** Direct access as the web app's role. */
export const appRole = new pg.Pool({ connectionString: TEST_ENV.DATABASE_URL, max: 20 });

afterAll(async () => {
  await Promise.all([owner.end(), appRole.end(), closePool()]);
});
