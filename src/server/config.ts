import { z } from "zod";

const secret = z.string().min(24);

const schema = z
  .object({
    APP_ORIGIN: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
    DATABASE_URL: z.string().min(1),
    PAYMENT_PROVIDER_URL: z.url({ protocol: /^https?$/ }),
    PAYMENT_API_KEY: secret,
    PAYMENT_WEBHOOK_SECRET: secret,
    TRUST_PROXY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const { hostname, protocol } = new URL(env.APP_ORIGIN);
    if (hostname === "localhost" || hostname === "127.0.0.1") return;
    if (protocol !== "https:") ctx.addIssue({ code: "custom", message: "APP_ORIGIN must use https" });
    if (`${env.DATABASE_URL}${env.PAYMENT_API_KEY}${env.PAYMENT_WEBHOOK_SECRET}`.includes("dev-only")) {
      ctx.addIssue({ code: "custom", message: "replace the dev-only secrets" });
    }
  })
  .transform((env) => ({
    appOrigin: env.APP_ORIGIN,
    secureCookies: env.APP_ORIGIN.startsWith("https:"),
    databaseUrl: env.DATABASE_URL,
    paymentProviderUrl: env.PAYMENT_PROVIDER_URL,
    paymentApiKey: env.PAYMENT_API_KEY,
    paymentWebhookSecret: env.PAYMENT_WEBHOOK_SECRET,
    trustProxy: env.TRUST_PROXY === "1",
  }));

export type Config = z.infer<typeof schema>;

export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Name the settings, never their values.
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`.trim());
    throw new Error(`Invalid configuration: ${problems.join("; ")}`);
  }
  return result.data;
}

let cached: Config | undefined;

/** Read on first use, so that "next build" needs no settings. */
export function config(): Config {
  return (cached ??= parseConfig(process.env));
}
