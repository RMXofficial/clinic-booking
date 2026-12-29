// A stand-in for a payment company. It moves no money and asks for no card.
// It runs apart from the app and talks to it only over HTTP, as a real one would.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

type Settings = { url: string; apiKey: string; webhookSecret: string; webhookUrl: string; listenHost?: string };
type Order = { reference: string; amountCents: number; currency: string; description: string; returnUrl: string };
type Checkout = Order & { id: string; outcome?: "succeeded" | "failed" };

const RETRY_DELAYS_MS = [0, 500, 2_000];

export function startFakeProvider(settings: Settings): Promise<Server> {
  const checkouts = new Map<string, Checkout>(); // in memory: lost on restart

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      console.error("fake provider:", error);
      if (!response.headersSent) send(response, 500, "text/plain", "Error");
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname } = new URL(request.url ?? "/", settings.url);

    if (request.method === "GET" && pathname === "/health") return send(response, 200, "text/plain", "ok");

    if (request.method === "POST" && pathname === "/v1/checkouts") {
      if (!sameText(request.headers.authorization ?? "", `Bearer ${settings.apiKey}`)) {
        return send(response, 401, "application/json", '{"error":"bad api key"}');
      }
      const order = parseOrder(await readText(request));
      if (!order) return send(response, 400, "application/json", '{"error":"bad order"}');
      let checkout = [...checkouts.values()].find((item) => item.reference === order.reference);
      if (!checkout) {
        checkout = { ...order, id: randomUUID() };
        checkouts.set(checkout.id, checkout);
      }
      const url = new URL(`/checkout/${checkout.id}`, settings.url).href;
      return send(response, 200, "application/json", JSON.stringify({ id: checkout.id, url }));
    }

    const checkout = checkouts.get(/^\/checkout\/([\w-]+)$/.exec(pathname)?.[1] ?? "");
    if (!checkout) return send(response, 404, "text/html", page("<h1>Checkout not found</h1>"));

    if (request.method === "POST") {
      if (!checkout.outcome) {
        const chosen = new URLSearchParams(await readText(request)).get("outcome");
        checkout.outcome = chosen === "pay" ? "succeeded" : "failed";
        await notify(checkout, checkout.outcome);
      }
      response.writeHead(303, { location: checkout.returnUrl }).end();
      return;
    }
    send(response, 200, "text/html", checkoutPage(checkout));
  }

  /** Signed, and repeated with the same event id until the app answers 2xx. */
  async function notify(checkout: Checkout, outcome: "succeeded" | "failed"): Promise<void> {
    const { reference, amountCents, currency } = checkout;
    const payload = JSON.stringify({
      id: `evt_${checkout.id}`,
      type: `payment.${outcome}`,
      data: { reference, amountCents, currency },
    });
    for (const delay of RETRY_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", settings.webhookSecret).update(`${timestamp}.${payload}`).digest("hex");
      try {
        const answer = await fetch(settings.webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json", "payment-signature": `t=${timestamp},v1=${signature}` },
          body: payload,
        });
        if (answer.ok) return;
        console.error(`fake provider: webhook answered ${answer.status}`);
      } catch (error) {
        console.error("fake provider: webhook failed:", error);
      }
    }
  }

  const { hostname, port } = new URL(settings.url);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), settings.listenHost ?? hostname, () => resolve(server));
  });
}

async function readText(request: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of request.setEncoding("utf8")) {
    text += chunk;
    if (text.length > 10_000) throw new Error("Request too large");
  }
  return text;
}

function parseOrder(text: string): Order | undefined {
  try {
    const { reference, amountCents, currency, description, returnUrl } = JSON.parse(text) as Order;
    const strings = [reference, currency, description, returnUrl].every((value) => typeof value === "string");
    if (!strings || !Number.isInteger(amountCents) || amountCents <= 0) return undefined;
    if (!/^https?:$/.test(new URL(returnUrl).protocol)) return undefined;
    return { reference, amountCents, currency, description, returnUrl };
  } catch {
    return undefined;
  }
}

function sameText(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

function send(response: ServerResponse, status: number, type: string, body: string): void {
  response.writeHead(status, {
    "content-type": `${type}; charset=utf-8`,
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function checkoutPage(checkout: Checkout): string {
  const amount = `${(checkout.amountCents / 100).toFixed(2)} ${escapeHtml(checkout.currency)}`;
  const action = checkout.outcome
    ? `<p>This checkout is closed.</p><p><a href="${escapeHtml(checkout.returnUrl)}">Back to the clinic</a></p>`
    : `<form method="post">
        <button name="outcome" value="pay">Pay ${amount}</button>
        <button name="outcome" value="decline" class="plain">Decline the payment</button>
      </form>`;
  return page(`<h1>Fake Pay</h1>
    <p><strong>Test only.</strong> No money moves and no card is needed.</p>
    <p>${escapeHtml(checkout.description)}<br>${amount}</p>${action}`);
}

const page = (content: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake Pay (test)</title><link rel="icon" href="data:,">
<style>
  body { margin: 0; padding: 2rem 1rem; font: 1.0625rem/1.5 system-ui, sans-serif; color: #222; background: #e9e9ec; }
  main { max-width: 24rem; margin: 0 auto; padding: 1.5rem; background: #fff; border: 2px dashed #6a6a75; }
  h1 { margin-top: 0; }
  button { display: block; width: 100%; min-height: 3rem; margin-top: .75rem; font: inherit; color: #fff; background: #3b3b98; border: 2px solid #3b3b98; border-radius: .375rem; cursor: pointer; }
  .plain { color: #3b3b98; background: #fff; }
  :focus-visible { outline: 3px solid #d97500; outline-offset: 2px; }
</style></head><body><main>${content}</main></body></html>`;

if (import.meta.main) {
  const need = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`Set ${name}.`);
    return value;
  };
  await startFakeProvider({
    url: need("PAYMENT_PUBLIC_URL"),
    apiKey: need("PAYMENT_API_KEY"),
    webhookSecret: need("PAYMENT_WEBHOOK_SECRET"),
    webhookUrl: need("PAYMENT_WEBHOOK_URL"),
    listenHost: process.env.LISTEN_HOST ?? "127.0.0.1",
  });
  console.log(`Fake payment provider: ${need("PAYMENT_PUBLIC_URL")}`);
}
