import { registerInput } from "../../../../lib/schemas.ts";
import { register } from "../../../../server/auth.ts";
import { route } from "../../../../server/http.ts";

export const POST = route({ body: registerInput }, async ({ body }) => {
  const { user, setCookie } = await register(body);
  return Response.json({ user }, { status: 201, headers: { "set-cookie": setCookie } });
});
