import { describe, expect, it } from "vitest";
import { databasePoolConfig, describeDatabaseUrl } from "@/server/db-config";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
const POOLER =
  "postgresql://postgres.ref:secret@aws-1-eu-central-1.pooler.supabase.com:6543/postgres";

describe("databasePoolConfig", () => {
  it("uses a local URL unchanged, without TLS", () => {
    const url = "postgresql://docket:docket@localhost:5433/docket_dev";
    expect(databasePoolConfig({ DATABASE_URL: url })).toEqual({ connectionString: url });
  });

  it("verifies TLS against the given CA and drops URL-level TLS settings", () => {
    const config = databasePoolConfig({
      DATABASE_URL: `${POOLER}?sslmode=require&sslcert=../ca.crt&sslaccept=strict`,
      DATABASE_SSL_CA: PEM,
    });
    expect(config.ssl).toEqual({
      ca: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----",
      rejectUnauthorized: true,
    });
    expect(config.connectionString).toBe(POOLER);
  });

  it("rejects a missing URL or a CA that is not PEM", () => {
    expect(() => databasePoolConfig({})).toThrow("DATABASE_URL is not set");
    expect(() => databasePoolConfig({ DATABASE_URL: POOLER, DATABASE_SSL_CA: "abc" })).toThrow(
      /PEM/,
    );
  });
});

describe("describeDatabaseUrl", () => {
  it("never includes credentials", () => {
    const text = describeDatabaseUrl(POOLER);
    expect(text).toBe("aws-1-eu-central-1.pooler.supabase.com:6543/postgres");
    expect(text).not.toContain("secret");
  });
});
