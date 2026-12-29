import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

/** Starts a private PostgreSQL server for development and tests, from an npm package. */
export async function startLocalPostgres(url: string, folder: string, persistent: boolean) {
  const { port, username, password } = new URL(url);
  const output: string[] = [];
  const server = new EmbeddedPostgres({
    databaseDir: folder,
    port: Number(port),
    user: username,
    password: decodeURIComponent(password),
    authMethod: "scram-sha-256",
    persistent,
    autoRehydrateSymlinks: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: (message) => output.push(String(message)),
    onError: (message) => output.push(String(message)),
  });
  try {
    if (!existsSync(`${folder}/PG_VERSION`)) await server.initialise();
    await server.start();
  } catch (error) {
    throw new Error(`PostgreSQL did not start on port ${port}:\n${output.join("")}`, { cause: error });
  }
  return server;
}
