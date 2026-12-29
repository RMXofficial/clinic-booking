/** Settings for the unit and API tests. The database is created for the run and thrown away. */
export const TEST_ENV = {
  APP_ORIGIN: "http://127.0.0.1:4340",
  DATABASE_URL: "postgres://clinic_app:test-app-password@127.0.0.1:4343/clinic_test",
  DATABASE_ADMIN_URL: "postgres://postgres:test-admin-password@127.0.0.1:4343/clinic_test",
  PAYMENT_PROVIDER_URL: "http://127.0.0.1:4344",
  PAYMENT_API_KEY: "test-payment-api-key-0123456789",
  PAYMENT_WEBHOOK_SECRET: "test-webhook-secret-0123456789",
  TRUST_PROXY: "",
};
