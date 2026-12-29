import { dateInput } from "../../../../../lib/schemas.ts";
import { doctorWithSlots } from "../../../../../server/doctors.ts";
import { route, validate } from "../../../../../server/http.ts";
import { z } from "zod";

const queryInput = z.object({ date: dateInput });

export const GET = route({}, async ({ params, query }) => {
  const { date } = validate(queryInput, { date: query.get("date") ?? "" });
  const { days } = await doctorWithSlots(params.id!, date, 1);
  return days[0];
});
