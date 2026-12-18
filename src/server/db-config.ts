import type { PoolConfig } from "pg";

/**
 * node-postgres settings for DATABASE_URL (no "server-only": also used by scripts/db-check.ts).
 *
 * Local Docker PostgreSQL: the URL is used as-is (no TLS).
 * Supabase: its server certificates are issued by Supabase's own root CA, which Node does not
 * trust by default, and pg 8 treats `sslmode=require` as full verification. When DATABASE_SSL_CA
 * holds that CA certificate (PEM), TLS is always used and the server is verified against it; any
 * sslmode in the URL is ignored so it cannot weaken or replace this setting.
 */
export function databasePoolConfig(
  env: Record<string, string | undefined> = process.env,
): PoolConfig {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // A one-line value with literal "\n" sequences (common in hosting dashboards) is accepted too.
  const ca = env.DATABASE_SSL_CA?.replaceAll("\\n", "\n").trim();
  if (!ca) return { connectionString };
  if (!ca.includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error("DATABASE_SSL_CA must be a PEM certificate");
  }
  const url = new URL(connectionString);
  // TLS is configured here, so URL-level TLS settings are removed, including Prisma-engine-only
  // ones (sslcert, sslaccept) that pg would misread as client-certificate options.
  const tlsParams = ["sslmode", "ssl", "sslrootcert", "sslcert", "sslkey", "sslaccept"];
  for (const key of [...tlsParams, "uselibpqcompat"]) url.searchParams.delete(key);
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true } };
}

/** Host and port of a connection string, for messages. Never includes credentials. */
export function describeDatabaseUrl(value: string | undefined): string {
  if (!value) return "(not set)";
  try {
    const url = new URL(value);
    return `${url.hostname}:${url.port || "5432"}/${url.pathname.slice(1)}`;
  } catch {
    return "(unparseable URL)";
  }
}
