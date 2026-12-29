import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { webhookEvent } from "../lib/schemas.ts";
import { formatDay, formatTime } from "../lib/time.ts";
import { getAppointment } from "./appointments.ts";
import { config } from "./config.ts";
import { SYSTEM, asActor, audit, type User } from "./db.ts";
import { AppError } from "./errors.ts";
import { parseJson, validate } from "./http.ts";
import { describeError, log } from "./log.ts";

const CURRENCY = "EUR";
const MAX_AGE_SECONDS = 5 * 60;

/** Opens a checkout. Calling it again returns the same open checkout, not a second one. */
export async function startPayment(patient: User, appointmentId: string): Promise<{ checkoutUrl: string }> {
  const appointment = await getAppointment(patient, appointmentId);
  if (appointment.status !== "pending_payment") {
    throw new AppError(409, "not_payable", "This appointment is not waiting for a payment.");
  }
  const reference = await asActor(patient, async (db) => {
    await db.query(
      `insert into payments (appointment_id, amount_cents, currency) values ($1, $2, $3)
       on conflict (appointment_id) where status in ('pending', 'paid') do nothing`,
      [appointmentId, appointment.priceCents, CURRENCY],
    );
    const { rows } = await db.query<{ id: string }>(
      "select id from payments where appointment_id = $1 and status = 'pending'",
      [appointmentId],
    );
    return rows[0]?.id;
  });
  // Paid between the two steps.
  if (!reference) throw new AppError(409, "not_payable", "This appointment is already paid.");

  try {
    const response = await fetch(new URL("/v1/checkouts", config().paymentProviderUrl), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config().paymentApiKey}` },
      body: JSON.stringify({
        reference, // the provider returns the same checkout for the same reference
        amountCents: appointment.priceCents,
        currency: CURRENCY,
        // Nothing medical: the provider only needs to know when and with whom.
        description: `${appointment.doctorName}, ${formatDay(appointment.startsAt)} ${formatTime(appointment.startsAt)}`,
        returnUrl: `${config().appOrigin}/appointments`,
      }),
      signal: AbortSignal.timeout(5_000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Provider answered ${response.status}`);
    const { url } = z.object({ url: z.url({ protocol: /^https?$/ }) }).parse(await response.json());
    return { checkoutUrl: url };
  } catch (error) {
    log("error", "payment_provider_failed", { paymentId: reference, ...describeError(error) });
    throw new AppError(502, "provider_unavailable", "Payments are not available right now. Your time is still held.");
  }
}

export function signPayload(payload: string, timestamp: number, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

export function isValidSignature(payload: string, header: string | null, secret: string, now = Date.now()): boolean {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(now / 1000 - timestamp) > MAX_AGE_SECONDS) return false;
  const expected = Buffer.from(signPayload(payload, timestamp, secret), "hex");
  return timingSafeEqual(expected, Buffer.from(match[2]!, "hex"));
}

/** The only place where an appointment becomes confirmed. */
export async function handleWebhook(payload: string, signature: string | null): Promise<{ duplicate: boolean }> {
  if (!isValidSignature(payload, signature, config().paymentWebhookSecret)) {
    log("warn", "webhook_bad_signature");
    throw new AppError(400, "bad_signature", "Invalid signature.");
  }
  const event = validate(webhookEvent, parseJson(payload));
  const { reference, amountCents, currency } = event.data;

  return asActor(SYSTEM, async (db) => {
    // Same transaction as the effect: either both are stored or neither.
    const inserted = await db.query(
      "insert into webhook_events (id, type) values ($1, $2) on conflict (id) do nothing",
      [event.id, event.type],
    );
    if (inserted.rowCount === 0) return { duplicate: true };

    // Locks the appointment first, as cancelling does, so the two cannot interleave.
    const { rows } = await db.query<{ id: string; status: string }>(
      `select id, status from appointments
       where id = (select appointment_id from payments where id = $1) for update`,
      [reference],
    );
    const appointment = rows[0];
    const { rows: payments } = await db.query<{ status: string; amount: number; currency: string }>(
      "select status, amount_cents as amount, currency from payments where id = $1",
      [reference],
    );
    const payment = payments[0];
    if (!appointment || !payment || payment.amount !== amountCents || payment.currency !== currency) {
      log("error", "webhook_mismatch", { eventId: event.id });
      throw new AppError(422, "mismatch", "The event does not match a payment.");
    }

    const setPayment = (status: string) =>
      db.query("update payments set status = $2, updated_at = now() where id = $1", [reference, status]);

    if (event.type === "payment.failed") {
      if (payment.status === "pending") await setPayment("failed");
    } else if (payment.status === "pending" && appointment.status === "pending_payment") {
      await setPayment("paid");
      await db.query("update appointments set status = 'confirmed' where id = $1", [appointment.id]);
      await audit(db, SYSTEM, "appointment_confirmed", appointment.id);
    } else if (payment.status === "pending" || payment.status === "failed") {
      // The money arrived, but there is no appointment to give for it.
      await setPayment("refund_due");
      await audit(db, SYSTEM, "refund_due", appointment.id);
    }
    return { duplicate: false };
  });
}
