import { loginInput } from "../../../../lib/schemas.ts";
import { login } from "../../../../server/auth.ts";
import { clientAddress, route } from "../../../../server/http.ts";

export const POST = route({ body: loginInput }, async ({ request, body }) => {
  const { user, setCookie } = await login(body, clientAddress(request));
  return Response.json({ user }, { headers: { "set-cookie": setCookie } });
});
