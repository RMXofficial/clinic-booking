import { randomUUID } from "node:crypto";
import { z } from "zod";
import { actorFromToken, cookieName } from "./auth.ts";
import { config } from "./config.ts";
import type { Actor, Role, User } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { describeError, log } from "./log.ts";

const MAX_BODY_BYTES = 16 * 1024;

type Params = Record<string, string>;
type Context<A, B> = { request: Request; actor: A; body: B; params: Params; query: URLSearchParams };
type RouteHandler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;

type Options<B> = {
  /** Roles that may call the route. Left out: anyone, signed in or not. */
  roles?: readonly Role[];
  /** Schema of the JSON body. */
  body?: z.ZodType<B>;
  /** Only for the webhook, which proves its origin with a signature instead. */
  crossOrigin?: boolean;
};

export const ANY_ROLE = ["patient", "doctor", "admin"] as const;

/**
 * Every API route goes through here: origin check, sign-in, role, input
 * validation, one shape for errors, one log line per request.
 */
export function route<B>(
  options: Options<B> & { roles: readonly Role[] },
  handler: (context: Context<User, B>) => Promise<unknown>,
): RouteHandler;
export function route<B>(options: Options<B>, handler: (context: Context<Actor, B>) => Promise<unknown>): RouteHandler;
export function route<B>(
  options: Options<B>,
  handler: (context: Context<never, B>) => Promise<unknown>,
): RouteHandler {
  return async (request, context) => {
    const started = performance.now();
    const requestId = randomUUID();
    const { pathname, searchParams } = new URL(request.url);
    let actor: Actor | undefined;
    let response: Response;
    try {
      if (!options.crossOrigin) assertSameOrigin(request);
      actor = await actorFromToken(sessionToken(request));
      assertRole(actor, options.roles);
      // Next gives undefined, whatever its types say, for a path without [parameters]
      const params = ((await context.params) as Params | undefined) ?? {};
      if (params.id !== undefined && !z.uuid().safeParse(params.id).success) throw notFound();
      const body = (options.body ? await parseBody(request, options.body) : undefined) as B;
      const result = await handler({ request, actor: actor as never, body, params, query: searchParams });
      response = result instanceof Response ? result : Response.json(result);
    } catch (error) {
      response = errorResponse(error, requestId);
    }
    response.headers.set("x-request-id", requestId);
    response.headers.set("cache-control", "no-store");
    log("info", "request", {
      requestId,
      method: request.method,
      path: pathname,
      status: response.status,
      ms: Math.round(performance.now() - started),
      userId: actor?.id ?? undefined,
    });
    return response;
  };
}

function errorResponse(error: unknown, requestId: string): Response {
  if (error instanceof AppError) {
    const { status, code, message, fields } = error;
    return Response.json({ error: { code, message, fields }, requestId }, { status });
  }
  log("error", "unhandled_error", { requestId, ...describeError(error) });
  return Response.json(
    { error: { code: "internal", message: "Something went wrong on our side." }, requestId },
    { status: 500 },
  );
}

/** CSRF: a browser always sends Origin with POST and PUT, and a page cannot forge it. */
function assertSameOrigin(request: Request): void {
  if (request.method === "GET" || request.method === "HEAD") return;
  if (request.headers.get("origin") !== config().appOrigin) {
    throw new AppError(403, "wrong_origin", "This request did not come from the clinic's site.");
  }
}

function assertRole(actor: Actor, roles: readonly Role[] | undefined): void {
  if (!roles) return;
  if (actor.id === null) throw new AppError(401, "not_signed_in", "Sign in first.");
  if (!roles.includes(actor.role)) throw new AppError(403, "forbidden", "Your account cannot do this.");
}

export function sessionToken(request: Request): string | undefined {
  const prefix = `${cookieName()}=`;
  const pairs = (request.headers.get("cookie") ?? "").split(/;\s*/);
  return pairs.find((pair) => pair.startsWith(prefix))?.slice(prefix.length) || undefined;
}

/** The last X-Forwarded-For entry is the one our own proxy wrote; earlier ones can be invented. */
export function clientAddress(request: Request): string | undefined {
  if (!config().trustProxy) return undefined;
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || undefined;
}

export async function readBody(request: Request): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new AppError(413, "too_large", "The request is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function parseBody<B>(request: Request, schema: z.ZodType<B>): Promise<B> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") throw new AppError(415, "not_json", "Send application/json.");
  return validate(schema, parseJson(await readBody(request)));
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "bad_json", "The body is not valid JSON.");
  }
}

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join(".") || "body"] ??= issue.message;
  throw new AppError(422, "invalid", "Check the highlighted fields.", fields);
}
