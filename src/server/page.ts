import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { actorFromToken, cookieName } from "./auth.ts";
import type { Role, User } from "./db.ts";

export const HOME: Record<Role, string> = { patient: "/appointments", doctor: "/schedule", admin: "/admin" };

/** The signed-in user of this page view; looked up once per request. */
export const currentUser = cache(async (): Promise<User | undefined> => {
  const token = (await cookies()).get(cookieName())?.value;
  const actor = await actorFromToken(token);
  return actor.id === null ? undefined : actor;
});

export async function requireRole(role: Role, path: string): Promise<User> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (user.role !== role) redirect(HOME[user.role]);
  return user;
}
