type Level = "info" | "warn" | "error";

/** One JSON object per line. Pass ids and codes only: no bodies, e-mails, names or reasons. */
export function log(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...fields });
  (level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
}

/** Type, code and stack of an error. PostgreSQL's "detail" is left out: it can quote row values. */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { message: String(error) };
  const { code, constraint } = error as Error & { code?: unknown; constraint?: unknown };
  return { name: error.name, message: error.message, code, constraint, stack: error.stack };
}
