import "server-only";

// Production uses the __Host- prefix: the browser then only accepts the cookie over HTTPS, for
// this exact host and path "/", which blocks cookie injection from sibling subdomains.
const secure = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = secure ? "__Host-docket_session" : "docket_session";

function serialize(value: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** Set-Cookie value for a new session; the cookie lives no longer than the session itself. */
export function sessionCookie(token: string, expiresAt: Date): string {
  return serialize(token, (expiresAt.getTime() - Date.now()) / 1000);
}

/** Set-Cookie value that removes the session cookie. */
export function clearedSessionCookie(): string {
  return serialize("", 0);
}

/** Reads the session token from a Cookie request header. */
export function readSessionToken(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === SESSION_COOKIE) {
      const value = part.slice(index + 1).trim();
      // Tokens are 43-character base64url strings; anything else is ignored without a lookup.
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
    }
  }
  return undefined;
}
