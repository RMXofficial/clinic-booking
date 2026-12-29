import { listDoctors } from "../../../server/doctors.ts";
import { route } from "../../../server/http.ts";

export const GET = route({}, async () => ({ doctors: await listDoctors() }));
