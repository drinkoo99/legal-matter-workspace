import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, resetDatabase } from "./helpers";
import { testDatabaseUrl } from "./test-database";

afterAll(() => pool.end());

function runSeed() {
  const tsx = createRequire(import.meta.url).resolve("tsx/cli");
  execFileSync(process.execPath, [tsx, "prisma/seed.ts"], {
    stdio: "pipe",
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl(),
      SEED_ADMIN_PASSWORD: "integration-test-password",
    },
  });
}

async function counts() {
  const { rows } = await pool.query(`
    SELECT (SELECT count(*) FROM admin_users)::int AS admins,
           (SELECT count(*) FROM clients)::int AS clients,
           (SELECT count(*) FROM matters)::int AS matters,
           (SELECT count(*) FROM matters WHERE status = 'OPEN')::int AS open_matters,
           (SELECT count(*) FROM activity_events)::int AS events,
           (SELECT last_value FROM matter_reference_counters WHERE year = 2026) AS counter`);
  return rows[0];
}

describe("seed", () => {
  beforeAll(resetDatabase);

  it("creates the fictional dataset and can be re-run without duplicates", async () => {
    runSeed();
    const first = await counts();
    expect(first).toMatchObject({
      admins: 1,
      clients: 4,
      matters: 14,
      open_matters: 12,
      counter: 14,
    });
    runSeed();
    expect(await counts()).toEqual(first);
  });

  it("stores the administrator password as an Argon2id hash", async () => {
    const { rows } = await pool.query(`SELECT password_hash FROM admin_users`);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
  });
});
