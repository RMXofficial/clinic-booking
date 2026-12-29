import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startFakeProvider } from "../../fake-provider/server.ts";
import { TEST_ENV } from "../env.ts";
import { bookFirst, call, comingDate, doctorId, newPatient, owner, sendWebhook } from "./helpers.ts";

const petrov = await doctorId("Petrov");
let provider: Server;

beforeAll(async () => {
  provider = await startFakeProvider({
    url: TEST_ENV.PAYMENT_PROVIDER_URL,
    apiKey: TEST_ENV.PAYMENT_API_KEY,
    webhookSecret: TEST_ENV.PAYMENT_WEBHOOK_SECRET,
    webhookUrl: `${TEST_ENV.APP_ORIGIN}/api/webhooks/payments`,
  });
});
afterAll(() => void provider.close());

let events = 0;
async function unpaidVisit() {
  const patient = await newPatient();
  const appointment = await bookFirst(patient.cookie, petrov, comingDate(3, 2));
  const path = `/api/appointments/${appointment.id}`;
  const started = await call("POST", `${path}/payment`, { cookie: patient.cookie });
  const { rows } = await owner.query("select id from payments where appointment_id = $1", [appointment.id]);
  const event = (type: string, change = {}) => ({
    id: `evt_test_${Date.now()}_${++events}`,
    type,
    data: { reference: rows[0].id, amountCents: appointment.priceCents, currency: "EUR", ...change },
  });
  const state = async () => {
    const { body } = await call("GET", path, { cookie: patient.cookie });
    return [body.appointment.status, body.appointment.paymentStatus];
  };
  return { patient, path, started, event, state };
}

describe("checkout", () => {
  test("starting twice gives the same checkout and one payment", async () => {
    const { patient, path, started } = await unpaidVisit();
    expect(started.status).toBe(200);
    expect(started.body.checkoutUrl).toMatch(/^http:\/\/127\.0\.0\.1:4344\/checkout\//);
    const results = await Promise.all([1, 2, 3].map(() => call("POST", `${path}/payment`, { cookie: patient.cookie })));
    expect(new Set(results.map((result) => result.body.checkoutUrl))).toEqual(new Set([started.body.checkoutUrl]));
  });

  test("the provider refuses a wrong API key", async () => {
    const response = await fetch(`${TEST_ENV.PAYMENT_PROVIDER_URL}/v1/checkouts`, {
      method: "POST",
      headers: { authorization: "Bearer wrong" },
      body: "{}",
    });
    expect(response.status).toBe(401);
  });
});

describe("webhook (R5, R8)", () => {
  test("a signed success confirms the visit; repeats change nothing", async () => {
    const { event, state } = await unpaidVisit();
    const success = event("payment.succeeded");
    // The same event five times at once, as impatient retries would do
    const results = await Promise.all(Array.from({ length: 5 }, () => sendWebhook(success)));
    expect(results.map((result) => result.status)).toEqual([200, 200, 200, 200, 200]);
    expect(results.filter((result) => result.body.duplicate === false)).toHaveLength(1);
    expect(await state()).toEqual(["confirmed", "paid"]);
    const { rows } = await owner.query("select count(*)::int as count from webhook_events where id = $1", [success.id]);
    expect(rows[0].count).toBe(1);
  });

  test("forged, changed, old and unsigned events are refused and change nothing", async () => {
    const { event, state } = await unpaidVisit();
    const success = event("payment.succeeded");
    const attempts = [
      await sendWebhook(success, { secret: "guessed-secret" }),
      await sendWebhook(event("payment.failed"), { payload: JSON.stringify(success) }),
      await sendWebhook(success, { ageSeconds: 301 }),
      await call("POST", "/api/webhooks/payments", { body: success }),
    ];
    expect(attempts.map((result) => [result.status, result.body.error.code])).toEqual(
      attempts.map(() => [400, "bad_signature"]),
    );
    expect(await state()).toEqual(["pending_payment", "pending"]);
  });

  test("a wrong amount, currency or reference is refused and can be sent again correctly", async () => {
    const { event, state } = await unpaidVisit();
    const right = event("payment.succeeded");
    for (const change of [{ amountCents: 1 }, { currency: "USD" }, { reference: crypto.randomUUID() }]) {
      expect((await sendWebhook({ ...right, data: { ...right.data, ...change } })).status).toBe(422);
    }
    expect(await state()).toEqual(["pending_payment", "pending"]);
    expect((await sendWebhook(right)).body).toEqual({ duplicate: false });
    expect(await state()).toEqual(["confirmed", "paid"]);
  });

  test("a declined payment keeps the hold, and the patient can try again", async () => {
    const { patient, path, started, event, state } = await unpaidVisit();
    await sendWebhook(event("payment.failed"));
    expect(await state()).toEqual(["pending_payment", "failed"]);
    const retry = await call("POST", `${path}/payment`, { cookie: patient.cookie });
    expect(retry.status).toBe(200);
    expect(retry.body.checkoutUrl).not.toBe(started.body.checkoutUrl);
  });

  test("a late failure does not undo a success", async () => {
    const { event, state } = await unpaidVisit();
    await sendWebhook(event("payment.succeeded"));
    await sendWebhook(event("payment.failed"));
    expect(await state()).toEqual(["confirmed", "paid"]);
  });

  test("money that arrives after cancelling is marked as refund due", async () => {
    const { patient, path, event, state } = await unpaidVisit();
    await call("POST", `${path}/cancel`, { cookie: patient.cookie });
    await sendWebhook(event("payment.succeeded"));
    expect(await state()).toEqual(["cancelled", "refund_due"]);
  });

  test("cancel and success at the same moment never leave a paid cancelled visit", async () => {
    for (let round = 0; round < 5; round++) {
      const { patient, path, event, state } = await unpaidVisit();
      const [webhook, cancel] = await Promise.all([
        sendWebhook(event("payment.succeeded")),
        call("POST", `${path}/cancel`, { cookie: patient.cookie }),
      ]);
      expect([webhook.status, cancel.status]).toEqual([200, 200]);
      expect(await state()).toEqual(["cancelled", "refund_due"]);
    }
  });
});

test("when the provider is down the patient gets a clear error and keeps the time", async () => {
  const { patient, path, state } = await unpaidVisit();
  provider.closeAllConnections();
  await new Promise((resolve) => provider.close(resolve));
  const result = await call("POST", `${path}/payment`, { cookie: patient.cookie });
  expect([result.status, result.body.error.code]).toEqual([502, "provider_unavailable"]);
  expect((await state())[0]).toBe("pending_payment");
});
