/**
 * Read-only connectivity check for DATABASE_URL (runtime) and DIRECT_URL (migrations).
 *   npm run db:check            → local database from .env.local
 *   npm run db:supabase:check   → Supabase, from .env.supabase
 * Prints host, port, database, server version, TLS state and applied migrations. Never prints
 * credentials and never writes anything.
 */
import { config } from "dotenv";
import pg from "pg";
import { databasePoolConfig, describeDatabaseUrl } from "../src/server/db-config";

if (!process.env.DATABASE_URL) config({ path: ".env.local", quiet: true });

async function check(label: string, url: string | undefined): Promise<boolean> {
  if (!url) {
    console.log(`${label}: not set`);
    return true;
  }
  const client = new pg.Client(databasePoolConfig({ ...process.env, DATABASE_URL: url }));
  try {
    await client.connect();
    const { rows } = await client.query<{ version: string; has_migrations: boolean }>(
      `SELECT current_setting('server_version') AS version,
         to_regclass('public._prisma_migrations') IS NOT NULL AS has_migrations`,
    );
    // Separate query: PostgreSQL rejects a statement that names a missing table, even in a
    // branch that would not run, so the count is only asked for when the table exists.
    let migrations: string | null = null;
    if (rows[0].has_migrations) {
      const applied = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL`,
      );
      migrations = applied.rows[0].count;
    }
    const stream = (client as unknown as { connection: { stream: { encrypted?: boolean } } })
      .connection.stream;
    console.log(
      `${label}: OK  ${describeDatabaseUrl(url)}  PostgreSQL ${rows[0].version}  ` +
        `TLS=${stream.encrypted ? "yes" : "no"}  applied migrations=${migrations ?? "none (empty database)"}`,
    );
    return true;
  } catch (error) {
    // Driver messages do not contain the password; the URL itself is never printed.
    console.log(`${label}: FAILED  ${describeDatabaseUrl(url)}  ${(error as Error).message}`);
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function main() {
  const results = [
    await check("DATABASE_URL (runtime)   ", process.env.DATABASE_URL),
    await check("DIRECT_URL   (migrations)", process.env.DIRECT_URL),
  ];
  process.exitCode = results.every(Boolean) ? 0 : 1;
}

void main();
