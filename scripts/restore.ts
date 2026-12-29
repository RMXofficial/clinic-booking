import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { adminUrl, inTransaction, withAdmin } from "./admin.ts";
import { TABLES, type Backup } from "./backup.ts";
import { migrate } from "./migrate.ts";

function read(file: string): Backup {
  const text = gunzipSync(readFileSync(file)).toString("utf8");
  const split = text.indexOf("\n");
  const body = text.slice(split + 1);
  if (createHash("sha256").update(body).digest("hex") !== text.slice(0, split)) {
    throw new Error("The backup is damaged: the checksum does not match.");
  }
  return JSON.parse(body) as Backup;
}

/** Restores into an empty database only. Everything is stored, or nothing. */
export async function restore(file: string, url: string, appUrl: string): Promise<Record<string, number>> {
  const data = read(file);
  await migrate(url, appUrl);
  return withAdmin(url, (db) =>
    inTransaction(db, "begin", async () => {
      const { rows } = await db.query<{ name: string }>("select name from schema_migrations order by name");
      if (JSON.stringify(rows.map((row) => row.name)) !== JSON.stringify(data.migrations)) {
        throw new Error("The backup was made with a different schema. Check out the matching version of the code.");
      }
      const counts: Record<string, number> = {};
      for (const table of TABLES) {
        if ((await db.query(`select 1 from ${table} limit 1`)).rowCount) {
          throw new Error(`Refusing to restore: table ${table} is not empty.`);
        }
        for (const row of data.tables[table] ?? []) {
          await db.query(
            `insert into ${table} overriding system value select * from jsonb_populate_record(null::${table}, $1::jsonb)`,
            [row],
          );
        }
        counts[table] = data.tables[table]?.length ?? 0;
      }
      // Rows came with their own numbers, so move the counters past them.
      for (const table of ["working_hours", "audit_log"]) {
        await db.query(
          `select setval(pg_get_serial_sequence('${table}', 'id'), coalesce(max(id), 0) + 1, false) from ${table}`,
        );
      }
      return counts;
    }),
  );
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: npm run db:restore -- <file>   (into the empty database of DATABASE_ADMIN_URL)");
  console.log("Restored", await restore(file, adminUrl(), process.env.DATABASE_URL ?? ""));
}
