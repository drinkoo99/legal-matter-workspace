import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, resetDatabase } from "./helpers";
import { testDatabaseUrl } from "./test-database";

afterAll(() => pool.end());

function runSeed(script = "prisma/seed.ts", extraArgs: string[] = []) {
  const tsx = createRequire(import.meta.url).resolve("tsx/cli");
  return execFileSync(process.execPath, [tsx, ...extraArgs, script], {
    stdio: "pipe",
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl(),
      SEED_ADMIN_PASSWORD: "integration-test-password",
      SEED_VERIFY: "1",
    },
  }).toString();
}

// The workflow seed uses the application services, which import `server-only`.
const runWorkflowSeed = () => runSeed("prisma/seed-workflows.ts", ["--conditions=react-server"]);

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

  it("adds demo workflows through the services, additively and only once", async () => {
    const before = await counts();
    expect(runWorkflowSeed()).toMatch(/Demo workflows added to MAT-2026-014/);
    const { rows } = await pool.query(`
      SELECT (SELECT count(*) FROM documents)::int AS documents,
             (SELECT count(*) FROM document_versions)::int AS versions,
             (SELECT count(*) FROM document_versions WHERE kind = 'SIGNED')::int AS signed,
             (SELECT count(*) FROM signature_requests WHERE status = 'VIEWED')::int AS awaiting,
             (SELECT count(*) FROM signature_requests WHERE status = 'SIGNED' AND signed_sha256 IS NOT NULL AND signed_version_id IS NOT NULL)::int AS evidence,
             (SELECT array_agg(status::text ORDER BY status::text) FROM document_requests) AS requests,
             (SELECT count(*) FROM email_outbox WHERE status <> 'SENT')::int AS unsent`);
    expect(rows[0]).toMatchObject({
      documents: 8,
      signed: 2,
      awaiting: 1,
      evidence: 2,
      requests: ["ACCEPTED", "CHANGES_REQUESTED", "NEEDS_REVIEW", "REQUESTED"],
      unsent: 0,
    });
    expect(rows[0].versions).toBeGreaterThanOrEqual(9);
    // Existing seeded records are untouched; re-running adds nothing.
    expect((await counts()).matters).toBe(before.matters);
    expect(runWorkflowSeed()).toMatch(/already present/);
  }, 120_000); // starts the seed script twice in child processes

  it("stores the administrator password as an Argon2id hash", async () => {
    const { rows } = await pool.query(`SELECT password_hash FROM admin_users`);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
  });
});
