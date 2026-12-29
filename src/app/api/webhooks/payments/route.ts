import { readBody, route } from "../../../../server/http.ts";
import { handleWebhook } from "../../../../server/payments.ts";

export const POST = route({ crossOrigin: true }, async ({ request }) =>
  handleWebhook(await readBody(request), request.headers.get("payment-signature")),
);
