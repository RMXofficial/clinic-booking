import pg from "pg";
import { config } from "./config.ts";
import { describeError, log } from "./log.ts";

export type Role = "patient" | "doctor" | "admin";
export type User = { id: string; role: Role };
/** "system" is for sign-in, sessions and the webhook only. */
export type Actor = User | { id: null; role: "system" | "anonymous" };

export const SYSTEM: Actor = { id: null, role: "system" };
export const ANONYMOUS: Actor = { id: null, role: "anonymous" };

// Kept on globalThis because the dev server reloads modules.
const store = globalThis as typeof globalThis & { clinicPool?: pg.Pool | undefined };

function pool(): pg.Pool {
  if (!store.clinicPool) {
    store.clinicPool = new pg.Pool({
      connectionString: config().databaseUrl,
      max: 10,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
    });
    store.clinicPool.on("error", (error) => log("error", "db_idle_client_error", describeError(error)));
  }
  return store.clinicPool;
}

export async function closePool(): Promise<void> {
  await store.clinicPool?.end();
  store.clinicPool = undefined;
}

const hasCode = (error: unknown, ...codes: string[]) =>
  error instanceof pg.DatabaseError && codes.includes(error.code ?? "");

/** The name of the constraint that refused a row, if that is what happened. */
export function violatedConstraint(error: unknown): string | undefined {
  return hasCode(error, "23P01", "23505") ? (error as pg.DatabaseError).constraint : undefined;
}

/**
 * Runs work in one transaction as the given actor. The role and user id are
 * local to the transaction, so a pooled connection never carries them over.
 * Deadlocks are retried: two inserts for one time can wait on each other.
 */
export async function asActor<T>(actor: Actor, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const db = await pool().connect();
    let broken: Error | undefined;
    try {
      await db.query("begin");
      await db.query("select set_config('app.role', $1, true), set_config('app.user_id', $2, true)", [
        actor.role,
        actor.id ?? "",
      ]);
      const result = await work(db);
      await db.query("commit");
      return result;
    } catch (error) {
      await db.query("rollback").catch((rollbackError: Error) => (broken = rollbackError));
      if (attempt < 3 && hasCode(error, "40P01", "40001")) continue;
      throw error;
    } finally {
      db.release(broken); // a connection that cannot roll back is thrown away
    }
  }
}

export async function audit(db: pg.PoolClient, actor: Actor, action: string, entityId: string): Promise<void> {
  await db.query("insert into audit_log (actor_role, actor_id, action, entity_id) values ($1, $2, $3, $4)", [
    actor.role,
    actor.id,
    action,
    entityId,
  ]);
}
