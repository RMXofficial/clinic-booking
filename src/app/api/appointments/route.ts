import { z } from "zod";
import { bookingInput, dateInput } from "../../../lib/schemas.ts";
import { book, listAppointments } from "../../../server/appointments.ts";
import { ANY_ROLE, route, validate } from "../../../server/http.ts";

const rangeInput = z.object({ from: dateInput.optional(), to: dateInput.optional() });

export const GET = route({ roles: ANY_ROLE }, async ({ actor, query }) => {
  const range = validate(rangeInput, { from: query.get("from") ?? undefined, to: query.get("to") ?? undefined });
  return { appointments: await listAppointments(actor, range) };
});

export const POST = route({ roles: ["patient"], body: bookingInput }, async ({ actor, body }) =>
  Response.json({ appointment: await book(actor, body) }, { status: 201 }),
);
