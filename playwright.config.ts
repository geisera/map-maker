import { defineConfig, devices } from "@playwright/test";
import { databaseUrl, ports, serviceRoleKey, servicesUrl } from "./tests/e2e/support/env.mjs";

// Run with `npm run test:e2e` after `npm run build`. Needs Postgres (E2E_ADMIN_DATABASE_URL) and a
// PostgREST binary (POSTGREST_BIN). Tests share one database and one daily quota, so they run serially.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // A broken build stops after ten failures instead of letting every test time out (and retry).
  maxFailures: process.env.CI ? 10 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${ports.app}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
  metadata: { databaseUrl },
  webServer: [
    {
      command: `${process.env.POSTGREST_BIN || "postgrest"} tests/e2e/.tmp/postgrest.conf`,
      url: `http://127.0.0.1:${ports.postgrest}/`,
      reuseExistingServer: false,
    },
    {
      command: "node tests/e2e/support/services.mjs",
      url: `${servicesUrl}/__health`,
      reuseExistingServer: false,
    },
    {
      command: `npx next start -p ${ports.app}`,
      url: `http://localhost:${ports.app}/create`,
      reuseExistingServer: false,
      env: {
        SUPABASE_URL: servicesUrl,
        SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
        OPENAI_API_KEY: "e2e",
        OPENAI_BASE_URL: `${servicesUrl}/openai/v1`,
        COMMERCE_MODE: "test",
        PRODIGI_API_KEY: "e2e-prodigi",
        PRODIGI_API_BASE: `${servicesUrl}/prodigi/v4.0`,
        STRIPE_SECRET_KEY: "sk_test_e2e",
        STRIPE_API_BASE: servicesUrl,
        STRIPE_WEBHOOK_SECRET: "whsec_e2e",
        PUBLIC_APP_URL: `http://localhost:${ports.app}`,
        RESEND_API_KEY: "re_e2e",
        RESEND_API_BASE: `${servicesUrl}/resend`,
        EMAIL_FROM: "Worldbuilder Maps <orders@example.test>",
        CRON_SECRET: "cron-e2e",
        ADMIN_PASSWORD: "e2e-admin-password",
        ADMIN_EMAIL: "ops@example.test",
        // Test-only signing secret for the Resend webhook stand-in (not the live secret, which is set in Vercel).
        RESEND_WEBHOOK_SECRET: `whsec_${Buffer.from("e2e-resend-webhook-secret").toString("base64")}`,
      },
    },
  ],
});
