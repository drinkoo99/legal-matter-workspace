import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed, expiring capability tokens for the local storage driver (the stand-in for Supabase's
 * signed URLs). A token names one object, one operation and an expiry; it is HMAC-SHA256 signed
 * with STORAGE_SIGNING_SECRET, or with a random per-process secret when that is unset.
 */
export type LocalGrant = { key: string; op: "put" | "get"; exp: number; name?: string };

const secret = process.env.STORAGE_SIGNING_SECRET
  ? Buffer.from(process.env.STORAGE_SIGNING_SECRET, "utf8")
  : randomBytes(32);

const sign = (payload: string) => createHmac("sha256", secret).update(payload).digest("base64url");

export function signGrant(grant: LocalGrant): string {
  const payload = Buffer.from(JSON.stringify(grant), "utf8").toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** The grant, or null when the token is malformed, tampered with or expired. */
export function verifyGrant(token: string, now = Date.now()): LocalGrant | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as LocalGrant;
    if (typeof grant.key !== "string" || (grant.op !== "put" && grant.op !== "get")) return null;
    if (typeof grant.exp !== "number" || grant.exp <= now) return null;
    return grant;
  } catch {
    return null;
  }
}
