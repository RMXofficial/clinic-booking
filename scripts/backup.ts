import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { adminUrl, inTransaction, withAdmin } from "./admin.ts";

/**
 * Order matters: a table comes after the tables it refers to.
 * Sessions and login attempts are left out, so a restore signs everyone out.
 */
export const TABLES = [
  "users",
  "patients",
  "doctors",
  "working_hours",
  "appointments",
  "payments",
  "webhook_events",
  "audit_log",
] as const;

export type Backup = { createdAt: string; migrations: string[]; tables: Record<string, string[]> };

/** Rows as JSON text produced by PostgreSQL, which keeps microseconds and all types intact. */
export async function backup(url: string, file: string): Promise<Record<string, number>> {
  const data = await withAdmin(url, (db) =>
    // One snapshot for all tables, while the clinic keeps working.
    inTransaction(db, "begin isolation level repeatable read read only", async () => {
      const { rows } = await db.query<{ name: string }>("select name from schema_migrations order by name");
      const result: Backup = {
        createdAt: new Date().toISOString(),
        migrations: rows.map((row) => row.name),
        tables: {},
      };
      for (const table of TABLES) {
        const { rows } = await db.query<{ row: string }>(`select to_jsonb(t)::text as row from ${table} t order by 1`);
        result.tables[table] = rows.map(({ row }) => row);
      }
      return result;
    }),
  );
  const body = JSON.stringify(data);
  const checksum = createHash("sha256").update(body).digest("hex");
  // Only the owner may read it: it holds personal data and password hashes. Never overwrites.
  writeFileSync(file, gzipSync(`${checksum}\n${body}`), { mode: 0o600, flag: "wx" });
  return Object.fromEntries(Object.entries(data.tables).map(([table, rows]) => [table, rows.length]));
}

if (import.meta.main) {
  let file = process.argv[2];
  if (!file) {
    mkdirSync("backups", { recursive: true, mode: 0o700 });
    file = `backups/clinic-${new Date().toISOString().replace(/[:.]/g, "-")}.json.gz`;
  }
  const counts = await backup(adminUrl(), file);
  console.log(`Wrote ${file}`, counts);
}
