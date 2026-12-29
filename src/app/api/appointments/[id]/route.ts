import { getAppointment } from "../../../../server/appointments.ts";
import { ANY_ROLE, route } from "../../../../server/http.ts";

export const GET = route({ roles: ANY_ROLE }, async ({ actor, params }) => ({
  appointment: await getAppointment(actor, params.id!),
}));
