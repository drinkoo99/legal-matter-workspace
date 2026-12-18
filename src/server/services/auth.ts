import "server-only";
import type { LoginInput } from "@/lib/validation";
import { verifyAgainstDummy, verifyPassword } from "@/server/auth/password";
import {
  isLoginRateLimited,
  LOGIN_WINDOW_MINUTES,
  recordLoginAttempt,
} from "@/server/auth/rate-limit";
import {
  type AdminIdentity,
  createSession,
  revokeSession,
  type SessionMeta,
  validateSessionToken,
} from "@/server/auth/session";
import { db } from "@/server/db";
import { ApiError } from "@/server/http";

export const INVALID_CREDENTIALS = "The email or password is incorrect.";
export const RATE_LIMITED = `Too many sign-in attempts. Please wait ${LOGIN_WINDOW_MINUTES} minutes and try again.`;

type LoginResult = { token: string; expiresAt: Date; admin: AdminIdentity };

/**
 * Signs the administrator in. The response never reveals whether the email exists: unknown
 * accounts cost the same Argon2id work and return the same message. Any session presented with
 * the request is revoked, so every login starts a fresh session (rotation).
 */
export async function login(
  input: LoginInput,
  meta: SessionMeta & { currentToken?: string },
): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();
  const keys = { email, ip: meta.ip ?? null };

  if (await isLoginRateLimited(keys)) {
    throw new ApiError(429, RATE_LIMITED, "rate_limited", undefined, {
      "Retry-After": String(LOGIN_WINDOW_MINUTES * 60),
    });
  }

  const admin = await db.adminUser.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, passwordHash: true },
  });
  const valid = admin
    ? await verifyPassword(admin.passwordHash, input.password)
    : await verifyAgainstDummy(input.password);
  await recordLoginAttempt(keys, valid);
  if (!admin || !valid) throw new ApiError(401, INVALID_CREDENTIALS, "invalid_credentials");

  const previous = await validateSessionToken(meta.currentToken);
  if (previous) await revokeSession(previous.sessionId);
  const rotatedFrom = previous?.admin.id === admin.id ? previous.sessionId : undefined;

  const session = await createSession(admin.id, meta, rotatedFrom);
  await db.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  return {
    token: session.token,
    expiresAt: session.expiresAt,
    admin: { id: admin.id, name: admin.name, email: admin.email },
  };
}

export async function logout(sessionId: string): Promise<void> {
  await revokeSession(sessionId);
}
