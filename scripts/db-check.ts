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
    const { rows } = await client.query<{ db: string; version: string; migrations: string | null }>(
      `SELECT current_database() AS db, current_setting('server_version') AS version,
         CASE WHEN to_regclass('public._prisma_migrations') IS NULL THEN NULL
              ELSE (SELECT count(*)::text FROM _prisma_migrations WHERE finished_at IS NOT NULL)
         END AS migrations`,
    );
    const stream = (client as unknown as { connection: { stream: { encrypted?: boolean } } })
      .connection.stream;
    console.log(
      `${label}: OK  ${describeDatabaseUrl(url)}  PostgreSQL ${rows[0].version}  ` +
        `TLS=${stream.encrypted ? "yes" : "no"}  applied migrations=${rows[0].migrations ?? "none (empty database)"}`,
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
