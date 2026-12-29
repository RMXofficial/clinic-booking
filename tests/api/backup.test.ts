import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { withAdmin } from "../../scripts/admin.ts";
import { TABLES, backup } from "../../scripts/backup.ts";
import { migrate } from "../../scripts/migrate.ts";
import { restore } from "../../scripts/restore.ts";
import { TEST_ENV } from "../env.ts";
import { owner } from "./helpers.ts";

const source = TEST_ENV.DATABASE_ADMIN_URL;
const target = source.replace("clinic_test", "clinic_restored");
const folder = mkdtempSync(join(tmpdir(), "clinic-backup-"));
const file = join(folder, "backup.json.gz");

const contents = (url: string) =>
  withAdmin(url, async (db) => {
    const result: Record<string, string[]> = {};
    for (const table of TABLES) {
      const { rows } = await db.query<{ row: string }>(`select t::text as row from ${table} t order by 1`);
      result[table] = rows.map(({ row }) => row);
    }
    return result;
  });

beforeAll(async () => {
  await owner.query("drop database if exists clinic_restored");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("a restored database holds the same rows and the same rules", async () => {
  const counts = await backup(source, file);
  expect(counts.appointments).toBeGreaterThan(0);
  expect(await restore(file, target, TEST_ENV.DATABASE_URL)).toEqual(counts);
  expect(await contents(target)).toEqual(await contents(source));

  await withAdmin(target, async (db) => {
    const copy = `insert into appointments (doctor_id, patient_id, starts_at, ends_at, price_cents, reason)
      select doctor_id, patient_id, starts_at, ends_at, 1, 'x' from appointments where status = 'confirmed' limit 1`;
    await expect(db.query(copy)).rejects.toThrow(/no_overlap/);
    // New rows get fresh numbers
    await db.query(
      "insert into audit_log (actor_role, action, entity_id) values ('system', 'after_restore', gen_random_uuid())",
    );
  });
}, 60_000);

test("the file is private, is never overwritten and holds no sessions", async () => {
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await expect(backup(source, file)).rejects.toThrow(/EEXIST/);
  expect(TABLES).not.toContain("sessions");
});

test("restore refuses a filled database and a damaged file", async () => {
  await expect(restore(file, target, TEST_ENV.DATABASE_URL)).rejects.toThrow(/not empty/);
  const { gunzipSync, gzipSync } = await import("node:zlib");
  const damaged = join(folder, "damaged.json.gz");
  writeFileSync(damaged, gzipSync(gunzipSync(readFileSync(file)).toString().replace("confirmed", "cancelled")));
  await expect(restore(damaged, target, TEST_ENV.DATABASE_URL)).rejects.toThrow(/checksum/);
});

test("running the migrations again changes nothing", async () => {
  expect(await migrate(source, TEST_ENV.DATABASE_URL)).toEqual([]);
});
