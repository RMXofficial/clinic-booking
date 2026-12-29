import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import { adminUrl, ensureDatabase, inTransaction, withAdmin } from "./admin.ts";

const FOLDER = new URL("../db/migrations/", import.meta.url);

/** Applies new files from db/migrations in order, each in its own transaction. Returns their names. */
export async function migrate(url: string, appUrl: string): Promise<string[]> {
  await ensureDatabase(url);
  return withAdmin(url, async (db) => {
    await db.query("select pg_advisory_lock(727274)"); // one migration at a time; freed on disconnect
    await ensureAppRole(db, appUrl);
    await db.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const { rows } = await db.query<{ name: string }>("select name from schema_migrations");
    const done = new Set(rows.map((row) => row.name));
    const pending = readdirSync(FOLDER).filter((name) => name.endsWith(".sql") && !done.has(name)).sort();
    for (const name of pending) {
      await inTransaction(db, "begin", async () => {
        await db.query(readFileSync(new URL(name, FOLDER), "utf8"));
        await db.query("insert into schema_migrations (name) values ($1)", [name]);
      });
    }
    return pending;
  });
}

/** Creates the restricted role of the web app, or updates its password. */
async function ensureAppRole(db: pg.Client, appUrl: string): Promise<void> {
  const { username, password } = new URL(appUrl);
  if (username !== "clinic_app") throw new Error("DATABASE_URL must use the clinic_app role.");
  const { rowCount } = await db.query("select 1 from pg_roles where rolname = 'clinic_app'");
  const secret = pg.escapeLiteral(decodeURIComponent(password));
  await db.query(
    `${rowCount ? "alter" : "create"} role clinic_app login nosuperuser nobypassrls nocreatedb nocreaterole password ${secret}`,
  );
}

if (import.meta.main) {
  const applied = await migrate(adminUrl(), process.env.DATABASE_URL ?? "");
  console.log(applied.length ? `Applied ${applied.join(", ")}` : "Nothing to apply.");
}
