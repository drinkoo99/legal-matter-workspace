import "server-only";
import { hash, verify } from "@node-rs/argon2";
import { generateToken } from "./crypto";

// Argon2id parameters used for any hash this module creates (OWASP baseline: m=19 MiB, t=2).
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

let dummyHash: Promise<string> | undefined;

/** Verifies a password against a stored Argon2id hash. Never throws for a malformed hash. */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/**
 * Spends the same work as a real verification when the account does not exist, so response
 * timing does not reveal which email addresses are registered.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hash(generateToken(), ARGON2_OPTIONS);
  await verifyPassword(await dummyHash, password);
  return false;
}
