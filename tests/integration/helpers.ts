import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect } from "vitest";
import { testDatabaseUrl } from "./test-database";

export const pool = new pg.Pool({ connectionString: testDatabaseUrl(), max: 6 });

/** PostgreSQL error codes used by the integrity rules. */
export const PgError = {
  unique: "23505",
  foreignKey: "23503",
  check: "23514",
  restrict: "23001",
} as const;

/** Empties every application table. TRUNCATE does not fire the row-level immutability triggers. */
export async function resetDatabase(): Promise<void> {
  const { rows } = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  await pool.query(
    `TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`,
  );
}

/** Runs `fn` inside a transaction on a dedicated connection; deferred checks fire at COMMIT. */
export async function inTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Two dedicated connections for concurrency tests. Both are always rolled back (a no-op after a
 * COMMIT) and released, even when an assertion fails half-way.
 */
export async function withTwoConnections(
  fn: (a: pg.PoolClient, b: pg.PoolClient) => Promise<void>,
): Promise<void> {
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    await fn(a, b);
  } finally {
    await a.query("ROLLBACK").catch(() => undefined);
    await b.query("ROLLBACK").catch(() => undefined);
    a.release();
    b.release();
  }
}

/**
 * Runs `fn` in a transaction with triggers (and therefore foreign keys) disabled, then rolls back.
 * Used only to prove that a CHECK constraint or unique index exists on its own, for rules that the
 * triggers already make unreachable through normal writes.
 */
export async function withoutTriggers(fn: (client: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await fn(client);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}

/**
 * Asserts that the promise is rejected by PostgreSQL with the given SQLSTATE code and, when
 * given, a message matching `message` — so a test cannot pass because of an unrelated failure.
 */
export async function expectPgError(
  promise: Promise<unknown>,
  code: string,
  message?: RegExp,
): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, "expected the database to reject the statement").toBeDefined();
  expect(error).toMatchObject({ code });
  if (message) expect((error as Error).message).toMatch(message);
}

export const uuid = () => randomUUID();

/** Deterministic 64-character lowercase hex value, e.g. for sha256 columns. */
export const hex64 = (seed: string | number) =>
  String(seed)
    .replace(/[^0-9a-f]/g, "")
    .padEnd(64, "a")
    .slice(0, 64);

/** Transaction-local proof that the caller holds a signing claim. */
export const proveSigningClaim = (q: Pick<pg.PoolClient, "query">, claimId: string) =>
  q.query(`SELECT set_config('docket.signing_claim_id', $1, true)`, [claimId]);

/** Transaction-local proof that the caller holds an upload lease. */
export const proveUploadLease = (q: Pick<pg.PoolClient, "query">, leaseOwner: string) =>
  q.query(`SELECT set_config('docket.upload_lease_owner', $1, true)`, [leaseOwner]);
