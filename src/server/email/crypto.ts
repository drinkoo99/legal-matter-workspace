import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption of client link tokens held in the email outbox, so the database never
 * contains a usable link in plain text. Layout: iv (12 bytes) ‖ auth tag (16) ‖ ciphertext.
 * The key is APP_ENCRYPTION_KEY (32 bytes, base64). Its version is stored with each row so the
 * key can be rotated later; outside production a random per-process key is used when it is unset.
 */
export const ENCRYPTION_KEY_VERSION = 1;

let devKey: Buffer | undefined;

function key(env: Record<string, string | undefined> = process.env): Buffer {
  const value = env.APP_ENCRYPTION_KEY;
  if (value) {
    const bytes = Buffer.from(value, "base64");
    if (bytes.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return bytes;
  }
  if (env.NODE_ENV === "production") throw new Error("APP_ENCRYPTION_KEY is not set");
  devKey ??= randomBytes(32);
  return devKey;
}

export function encryptSecret(plain: string, env?: Record<string, string | undefined>): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(env), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

/** Throws if the data was tampered with or encrypted with another key. */
export function decryptSecret(data: Uint8Array, env?: Record<string, string | undefined>): string {
  const bytes = Buffer.from(data);
  if (bytes.length < 29) throw new Error("Ciphertext is too short");
  const decipher = createDecipheriv("aes-256-gcm", key(env), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
