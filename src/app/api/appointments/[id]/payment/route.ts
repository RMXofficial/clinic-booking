import { route } from "../../../../../server/http.ts";
import { startPayment } from "../../../../../server/payments.ts";

export const POST = route({ roles: ["patient"] }, ({ actor, params }) => startPayment(actor, params.id!));
