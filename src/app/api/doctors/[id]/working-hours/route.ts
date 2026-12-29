import { hoursInput } from "../../../../../lib/schemas.ts";
import { getHours, replaceHours } from "../../../../../server/doctors.ts";
import { route } from "../../../../../server/http.ts";

export const GET = route({}, async ({ params }) => ({ hours: await getHours(params.id!) }));

export const PUT = route({ roles: ["admin"], body: hoursInput }, ({ actor, params, body }) =>
  replaceHours(actor, params.id!, body.hours),
);
