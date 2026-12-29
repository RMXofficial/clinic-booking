// Runs everything on this machine: PostgreSQL, the fake payment provider and Next.js.
// Usage: node scripts/stack.ts dev|start
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { parseConfig } from "../src/server/config.ts";
import { adminUrl } from "./admin.ts";
import { startLocalPostgres } from "./local-postgres.ts";
import { migrate } from "./migrate.ts";
import { DEMO, DEMO_PASSWORD, seed } from "./seed.ts";
import { startFakeProvider } from "../fake-provider/server.ts";

const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") throw new Error("Usage: node scripts/stack.ts dev|start");

const config = parseConfig(process.env);
const database = new URL(adminUrl());

function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    const finish = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.once("connect", () => finish(true)).once("error", () => finish(false));
  });
}

let postgres: Awaited<ReturnType<typeof startLocalPostgres>> | undefined;
if (database.hostname === "127.0.0.1" && !(await answers(database.hostname, Number(database.port || 5432)))) {
  postgres = await startLocalPostgres(database.href, process.env.LOCAL_PG_DIR ?? ".data/postgres", true);
}
await migrate(database.href, config.databaseUrl);
const seeded = process.env.SEED_DEMO === "1" && (await seed(database.href));

const provider = await startFakeProvider({
  url: config.paymentProviderUrl,
  apiKey: config.paymentApiKey,
  webhookSecret: config.paymentWebhookSecret,
  webhookUrl: `${config.appOrigin}/api/webhooks/payments`,
});

const { hostname, port } = new URL(config.appOrigin);
// The web app must not have the owner's connection string.
const { DATABASE_ADMIN_URL: _owner, ...env } = process.env;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "-H", hostname, "-p", port || "80"], {
  stdio: "inherit",
  env: { ...env, NEXT_TELEMETRY_DISABLED: "1" },
});

console.log(`Clinic: ${config.appOrigin}   Fake payment provider: ${config.paymentProviderUrl}`);
if (seeded) console.log(`Demo logins: ${Object.values(DEMO).join(", ")}   Password: ${DEMO_PASSWORD}`);

let stopping = false;
async function stop(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (next.exitCode === null && next.signalCode === null) {
    next.kill("SIGTERM");
    await new Promise((resolve) => next.once("exit", resolve));
  }
  provider.close();
  await postgres?.stop();
  process.exit(code);
}
next.once("exit", (code) => void stop(code ?? 1));
process.once("SIGINT", () => void stop(0));
process.once("SIGTERM", () => void stop(0));
