import { clearedCookie, endSession } from "../../../../server/auth.ts";
import { route, sessionToken } from "../../../../server/http.ts";

export const POST = route({}, async ({ request }) => {
  await endSession(sessionToken(request));
  return new Response(null, { status: 204, headers: { "set-cookie": clearedCookie() } });
});
