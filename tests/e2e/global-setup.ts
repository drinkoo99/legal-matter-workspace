import { execFileSync } from "node:child_process";
import pg from "pg";
import { testDatabaseUrl } from "../integration/test-database";
import { E2E_ADMIN } from "./credentials";

// Migrates, empties and seeds the *_test database with the demo data before the browser tests.
export default async function globalSetup() {
  const url = testDatabaseUrl(); // refuses anything that is not a *_test database
  const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
  // Playwright loads this file as CommonJS, so `require.resolve` is available.
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
    stdio: "inherit",
    env,
  });

  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const { rows } = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
    );
    await pool.query(
      `TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`,
    );
  } finally {
    await pool.end();
  }

  execFileSync(process.execPath, [require.resolve("tsx/cli"), "prisma/seed.ts"], {
    stdio: "inherit",
    env: { ...env, SEED_ADMIN_EMAIL: E2E_ADMIN.email, SEED_ADMIN_PASSWORD: E2E_ADMIN.password },
  });
}
