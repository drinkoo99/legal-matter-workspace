import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
import { testDatabaseUrl } from "./tests/integration/test-database";

// End-to-end tests drive the production build in a real browser. They use the guarded *_test
// database (reset and seeded by the global setup), never the development database.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    // The system Chrome (preinstalled on GitHub runners), so no browser download is needed.
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Documents go to the local storage driver in a throwaway folder: no Supabase credentials.
    env: {
      DATABASE_URL: testDatabaseUrl(),
      APP_URL: baseURL,
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: "test-results/e2e-storage",
      // Emails go to the console provider; the demo email log exposes the client links.
      EMAIL_PROVIDER: "console",
      // A production build refuses to queue links without an encryption key: use a throwaway one.
      APP_ENCRYPTION_KEY: process.env.APP_ENCRYPTION_KEY || randomBytes(32).toString("base64"),
      DEMO_MODE: "true",
    },
  },
});
