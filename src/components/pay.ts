import { send } from "./api.ts";

/** Goes to the provider's checkout page, or returns the reason why it cannot. */
export async function payFor(appointmentId: string): Promise<string | undefined> {
  const { data, error } = await send<{ checkoutUrl: string }>("POST", `/appointments/${appointmentId}/payment`);
  if (error) return error.message;
  window.location.assign(data.checkoutUrl);
  return undefined;
}
