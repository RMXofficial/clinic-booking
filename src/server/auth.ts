import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { config } from "./config.ts";
import { ANONYMOUS, SYSTEM, asActor, audit, violatedConstraint, type Actor, type Role, type User } from "./db.ts";
import { AppError } from "./errors.ts";
import { log } from "./log.ts";
import { hashPassword, verifyAgainstDecoy, verifyPassword } from "./password.ts";

const SESSION_SECONDS = 8 * 60 * 60;
const FAILURES_PER_EMAIL = 5;
const ATTEMPTS_PER_ADDRESS = 30;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// --- Sessions ---------------------------------------------------------------

/** The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain. */
export const cookieName = () => (config().secureCookies ? "__Host-session" : "session");

function cookie(value: string, maxAge: number): string {
  const secure = config().secureCookies ? "; Secure" : "";
  return `${cookieName()}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export const clearedCookie = () => cookie("", 0);

async function createSession(db: pg.PoolClient, userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.query("delete from sessions where expires_at <= now()");
  await db.query(
    "insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(secs => $3))",
    [sha256(token), userId, SESSION_SECONDS],
  );
  return cookie(token, SESSION_SECONDS);
}

export async function actorFromToken(token: string | undefined): Promise<Actor> {
  if (!token) return ANONYMOUS;
  const { rows } = await asActor(SYSTEM, (db) =>
    db.query<User>(
      `select u.id, u.role from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [sha256(token)],
    ),
  );
  return rows[0] ?? ANONYMOUS;
}

export async function endSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await asActor(SYSTEM, (db) => db.query("delete from sessions where token_hash = $1", [sha256(token)]));
}

// --- Login limit ------------------------------------------------------------

const emailKey = (email: string) => sha256(`email:${email}`);

/**
 * Counts the attempt before the password is checked, under a lock, so that
 * parallel guesses cannot slip past the limit. A success clears the count.
 */
async function countAttempt(key: string, limit: number): Promise<void> {
  const allowed = await asActor(SYSTEM, async (db) => {
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
    await db.query("delete from login_attempts where at <= now() - interval '15 minutes'");
    const { rows } = await db.query<{ count: number }>(
      "select count(*)::int as count from login_attempts where key = $1",
      [key],
    );
    if (rows[0]!.count >= limit) return false;
    await db.query("insert into login_attempts (key) values ($1)", [key]);
    return true;
  });
  if (!allowed) {
    log("warn", "login_blocked");
    throw new AppError(429, "too_many_attempts", "Too many attempts. Try again in 15 minutes.");
  }
}

// --- Sign in and register ---------------------------------------------------

export async function login(input: { email: string; password: string }, address: string | undefined) {
  if (address) await countAttempt(sha256(`address:${address}`), ATTEMPTS_PER_ADDRESS);
  await countAttempt(emailKey(input.email), FAILURES_PER_EMAIL);

  const { rows } = await asActor(SYSTEM, (db) =>
    db.query<User & { password_hash: string }>("select id, role, password_hash from users where email = $1", [
      input.email,
    ]),
  );
  const user = rows[0];
  // Hashing happens outside a transaction, so it does not hold a connection.
  const correct = user
    ? await verifyPassword(input.password, user.password_hash)
    : await verifyAgainstDecoy(input.password);
  if (!user || !correct) {
    log("warn", "login_failed", { userId: user?.id });
    throw new AppError(401, "bad_credentials", "Wrong e-mail or password.");
  }

  const setCookie = await asActor(SYSTEM, async (db) => {
    await db.query("delete from login_attempts where key = $1", [emailKey(input.email)]);
    return createSession(db, user.id);
  });
  log("info", "login_succeeded", { userId: user.id });
  return { user: { id: user.id, role: user.role }, setCookie };
}

export async function register(input: { email: string; password: string; fullName: string; phone: string }) {
  const passwordHash = await hashPassword(input.password);
  try {
    return await asActor(SYSTEM, async (db) => {
      // The role is fixed here. Nothing in the request can change it.
      const { rows } = await db.query<User>(
        "insert into users (email, password_hash, role) values ($1, $2, 'patient') returning id, role",
        [input.email, passwordHash],
      );
      const user = rows[0]!;
      await db.query("insert into patients (id, full_name, phone) values ($1, $2, $3)", [
        user.id,
        input.fullName,
        input.phone,
      ]);
      await audit(db, SYSTEM, "patient_registered", user.id);
      return { user, setCookie: await createSession(db, user.id) };
    });
  } catch (error) {
    if (violatedConstraint(error) === "users_email_key") {
      throw new AppError(409, "email_taken", "There is already an account with this e-mail.", {
        email: "Already registered. Sign in instead.",
      });
    }
    throw error;
  }
}

export async function profile(user: User): Promise<{ id: string; role: Role; email: string; name: string }> {
  const { rows } = await asActor(SYSTEM, (db) =>
    db.query(
      `select u.id, u.role, u.email, coalesce(p.full_name, d.display_name, 'Administrator') as name
       from users u left join patients p on p.id = u.id left join doctors d on d.id = u.id
       where u.id = $1`,
      [user.id],
    ),
  );
  return rows[0];
}
