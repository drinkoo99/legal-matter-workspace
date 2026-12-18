import "server-only";
import { db } from "@/server/db";
import { type LoginKeys, loginKeyHashes } from "./login-keys";

/**
 * Login throttling backed by PostgreSQL (login_attempts), so it holds across server instances.
 * Failed attempts are counted per email address and per IP over a sliding window; a successful
 * login resets the count for its keys. Only hashes of the keys are stored.
 */
export const LOGIN_WINDOW_MINUTES = 15;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 25;

async function recentFailures(keyHash: string): Promise<number> {
  const rows = await db.$queryRaw<{ failures: bigint }[]>`
    SELECT count(*) AS failures
    FROM login_attempts a
    WHERE a.key_hash = ${keyHash}
      AND NOT a.succeeded
      AND a.attempted_at > GREATEST(
        now() - make_interval(mins => ${LOGIN_WINDOW_MINUTES}),
        coalesce((SELECT max(s.attempted_at) FROM login_attempts s
                  WHERE s.key_hash = ${keyHash} AND s.succeeded), '-infinity'::timestamptz))`;
  return Number(rows[0]?.failures ?? 0);
}

/** True when this email or IP has too many recent failed attempts. */
export async function isLoginRateLimited(keys: LoginKeys): Promise<boolean> {
  const hashes = loginKeyHashes(keys);
  const [byEmail, byIp] = await Promise.all([
    recentFailures(hashes.email),
    hashes.ip ? recentFailures(hashes.ip) : Promise.resolve(0),
  ]);
  return byEmail >= MAX_FAILURES_PER_EMAIL || byIp >= MAX_FAILURES_PER_IP;
}

export async function recordLoginAttempt(keys: LoginKeys, succeeded: boolean): Promise<void> {
  const hashes = loginKeyHashes(keys);
  await db.loginAttempt.createMany({
    data: [hashes.email, hashes.ip]
      .filter((h): h is string => h !== null)
      .map((keyHash) => ({ keyHash, succeeded })),
  });
}
