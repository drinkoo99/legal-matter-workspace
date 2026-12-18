import { createHash, randomBytes } from "node:crypto";

/** 256-bit random token, URL-safe. Only its hash is ever stored. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Lowercase hex SHA-256, the format of every *_hash column. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
