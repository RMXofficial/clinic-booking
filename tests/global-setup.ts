import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startLocalPostgres } from "../scripts/local-postgres.ts";
import { migrate } from "../scripts/migrate.ts";
import { seed } from "../scripts/seed.ts";
import { TEST_ENV } from "./env.ts";

export default async function setup() {
  const folder = mkdtempSync(join(tmpdir(), "clinic-test-"));
  const server = await startLocalPostgres(TEST_ENV.DATABASE_ADMIN_URL, folder, false);
  await migrate(TEST_ENV.DATABASE_ADMIN_URL, TEST_ENV.DATABASE_URL);
  await seed(TEST_ENV.DATABASE_ADMIN_URL);
  return async () => {
    await server.stop();
    rmSync(folder, { recursive: true, force: true });
  };
}
