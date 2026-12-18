import "server-only";
import { isIP } from "node:net";
import { db } from "@/server/db";
import { generateToken, sha256Hex } from "./crypto";

/** Session lifetime: signed out after 12 hours without activity, and after 7 days in any case. */
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
/** Activity is written at most once a minute per session, not on every request. */
const TOUCH_INTERVAL_MS = 60 * 1000;

/** The authenticated administrator, as exposed to the rest of the application. */
export type AdminIdentity = { id: string; name: string; email: string };
export type AuthContext = { admin: AdminIdentity; sessionId: string };

export type SessionMeta = { ip?: string | null; userAgent?: string | null };

/** Creates a session and returns the raw token for the cookie. Only its SHA-256 is stored. */
export async function createSession(
  adminUserId: string,
  meta: SessionMeta,
  rotatedFromId?: string,
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const token = generateToken();
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_ABSOLUTE_MS);
  const session = await db.adminSession.create({
    data: {
      tokenHash: sha256Hex(token),
      adminUserId,
      rotatedFromId: rotatedFromId ?? null,
      createdAt: new Date(now),
      lastSeenAt: new Date(now),
      idleExpiresAt: new Date(now + SESSION_IDLE_MS),
      expiresAt,
      ip: meta.ip && isIP(meta.ip) ? meta.ip : null,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
    },
    select: { id: true },
  });
  return { token, sessionId: session.id, expiresAt };
}

/**
 * Resolves a raw session token to its administrator. Returns null for unknown, revoked, expired
 * or idle-expired sessions. A valid session's idle deadline slides forward (never past the
 * absolute expiry).
 */
export async function validateSessionToken(token: string | undefined): Promise<AuthContext | null> {
  if (!token) return null;
  const session = await db.adminSession.findUnique({
    where: { tokenHash: sha256Hex(token) },
    select: {
      id: true,
      revokedAt: true,
      expiresAt: true,
      idleExpiresAt: true,
      lastSeenAt: true,
      adminUser: { select: { id: true, name: true, email: true } },
    },
  });
  const now = Date.now();
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() <= now ||
    session.idleExpiresAt.getTime() <= now
  ) {
    return null;
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.adminSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: {
        lastSeenAt: new Date(now),
        idleExpiresAt: new Date(Math.min(now + SESSION_IDLE_MS, session.expiresAt.getTime())),
      },
    });
  }
  return { admin: session.adminUser, sessionId: session.id };
}

/** Revokes a session. Idempotent: an already-revoked session keeps its original revocation time. */
export async function revokeSession(sessionId: string): Promise<void> {
  await db.adminSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
