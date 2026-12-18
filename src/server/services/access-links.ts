import "server-only";
import { generateToken, sha256Hex } from "@/server/auth/crypto";
import { db } from "@/server/db";
import type { Tx } from "./shared";

/**
 * Secure client links (no accounts). A link is a 256-bit random token; only its SHA-256 is stored
 * in access_tokens. The raw token exists only in the URL handed to the client and, encrypted, in
 * the email outbox. The database keeps one live link per request and makes revocation and
 * consumption permanent.
 */

export const UPLOAD_LINK_DAYS = 14;
export const SIGN_LINK_DAYS = 14;

/** Raw tokens are 43-character base64url strings; anything else is rejected without a lookup. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000);

type Target =
  | { purpose: "UPLOAD"; documentRequestId: string }
  | { purpose: "SIGN"; signatureRequestId: string };

/** Issues a new link in the caller's transaction and returns the raw token (never stored). */
export async function issueLink(
  tx: Tx,
  target: Target,
  expiresAt: Date,
): Promise<{ id: string; token: string }> {
  const token = generateToken();
  const row = await tx.accessToken.create({
    data: {
      tokenHash: sha256Hex(token),
      purpose: target.purpose,
      documentRequestId: target.purpose === "UPLOAD" ? target.documentRequestId : null,
      signatureRequestId: target.purpose === "SIGN" ? target.signatureRequestId : null,
      expiresAt,
    },
    select: { id: true },
  });
  return { id: row.id, token };
}

/** Revokes the live link of a request, if any (revocation is permanent). */
export async function revokeLiveLinks(tx: Tx, target: Target): Promise<number> {
  const where =
    target.purpose === "UPLOAD"
      ? { documentRequestId: target.documentRequestId }
      : { signatureRequestId: target.signatureRequestId };
  const result = await tx.accessToken.updateMany({
    where: { ...where, purpose: target.purpose, revokedAt: null, consumedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export type LinkRow = {
  id: string;
  purpose: "SIGN" | "UPLOAD" | "SIGNED_COPY_DOWNLOAD";
  documentRequestId: string | null;
  signatureRequestId: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  consumedAt: Date | null;
};

export type LinkState = "live" | "expired" | "revoked" | "used";

export function linkState(link: LinkRow, now = Date.now()): LinkState {
  if (link.revokedAt) return "revoked";
  if (link.consumedAt) return "used";
  if (link.expiresAt.getTime() <= now) return "expired";
  return "live";
}

/** Finds a link by its raw token (hash lookup). Null for malformed or unknown tokens. */
export async function findLink(
  token: string,
  purpose: LinkRow["purpose"],
): Promise<LinkRow | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const link = await db.accessToken.findUnique({
    where: { tokenHash: sha256Hex(token) },
    select: {
      id: true,
      purpose: true,
      documentRequestId: true,
      signatureRequestId: true,
      expiresAt: true,
      revokedAt: true,
      consumedAt: true,
    },
  });
  if (!link || link.purpose !== purpose) return null;
  await db.accessToken
    .update({ where: { id: link.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);
  return link;
}

/** Public URL of a client link, built from APP_URL. */
export function linkUrl(kind: "upload" | "sign", token: string): string {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}/${kind}/${token}`;
}
