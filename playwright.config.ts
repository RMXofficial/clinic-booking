import { defineConfig } from "@playwright/test";

// The production build with its own database, provider and ports. Run "npm run build" first.
const APP_ORIGIN = "http://127.0.0.1:4345";

export default defineConfig({
  testDir: "tests/e2e",
  // One worker: the tests share one clinic.
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  // Pictures for the documentation are taken only on request: SCREENSHOTS=1
  testIgnore: process.env.SCREENSHOTS ? [] : ["screenshots.spec.ts"],
  use: { baseURL: APP_ORIGIN, timezoneId: "America/New_York", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 740 }, hasTouch: true } },
  ],
  webServer: {
    command: "rm -rf .data/e2e && node scripts/stack.ts start",
    url: `${APP_ORIGIN}/api/health`,
    timeout: 60_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: {
      APP_ORIGIN,
      DATABASE_URL: "postgres://clinic_app:test-app-password@127.0.0.1:4347/clinic",
      DATABASE_ADMIN_URL: "postgres://postgres:test-admin-password@127.0.0.1:4347/clinic",
      LOCAL_PG_DIR: ".data/e2e",
      PAYMENT_PROVIDER_URL: "http://127.0.0.1:4346",
      PAYMENT_API_KEY: "test-payment-api-key-0123456789",
      PAYMENT_WEBHOOK_SECRET: "test-webhook-secret-0123456789",
      SEED_DEMO: "1",
      TRUST_PROXY: "",
    },
  },
});
