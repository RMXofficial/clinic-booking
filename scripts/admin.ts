import pg from "pg";

/** Address of the database for the owner. Never used by the web app. */
export function adminUrl(): string {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error("Set DATABASE_ADMIN_URL (see .env.example).");
  return url;
}

export async function withAdmin<T>(url: string, work: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

export async function inTransaction<T>(db: pg.Client, begin: string, work: () => Promise<T>): Promise<T> {
  await db.query(begin);
  try {
    const result = await work();
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

/** Creates the database named in the URL if it is missing. */
export async function ensureDatabase(url: string): Promise<void> {
  const name = new URL(url).pathname.slice(1);
  const maintenance = new URL(url);
  maintenance.pathname = "/postgres";
  await withAdmin(maintenance.href, async (db) => {
    const { rowCount } = await db.query("select 1 from pg_database where datname = $1", [name]);
    if (rowCount === 0) await db.query(`create database ${pg.escapeIdentifier(name)}`);
  });
}
