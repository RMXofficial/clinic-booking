import { cancel } from "../../../../../server/appointments.ts";
import { route } from "../../../../../server/http.ts";

export const POST = route({ roles: ["patient", "admin"] }, async ({ actor, params }) => ({
  appointment: await cancel(actor, params.id!),
}));
