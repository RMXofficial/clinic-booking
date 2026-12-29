import { profile } from "../../../server/auth.ts";
import { ANY_ROLE, route } from "../../../server/http.ts";

export const GET = route({ roles: ANY_ROLE }, async ({ actor }) => ({ user: await profile(actor) }));
