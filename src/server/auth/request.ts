import "server-only";
import { isIP } from "node:net";
import { ApiError } from "@/server/http";
import { readSessionToken } from "./cookies";
import { type AuthContext, validateSessionToken } from "./session";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedOrigins(request: Request): Set<string> {
  const origins = new Set([new URL(request.url).origin]);
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // A malformed APP_URL simply adds nothing.
    }
  }
  return origins;
}

/**
 * CSRF defence for cookie-authenticated requests: every state-changing request must come from
 * this application's own origin. Browsers always send Origin on cross-origin POST/PATCH/DELETE;
 * when it is absent, the Fetch Metadata header must say the request is same-origin. Combined with
 * SameSite=Lax cookies and JSON-only bodies, a cross-site form or fetch cannot act as the admin.
 */
export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get("origin");
  if (origin) {
    if (allowedOrigins(request).has(origin)) return;
  } else if (request.headers.get("sec-fetch-site") === "same-origin") {
    return;
  }
  throw new ApiError(
    403,
    "This request was blocked because it did not come from Docket.",
    "forbidden_origin",
  );
}

/** The authenticated admin for an API request, or a 401 error. The session is checked in the database. */
export async function requireAdmin(request: Request): Promise<AuthContext> {
  const auth = await validateSessionToken(readSessionToken(request.headers.get("cookie")));
  if (!auth)
    throw new ApiError(401, "Your session has ended. Please sign in again.", "unauthenticated");
  return auth;
}

/** Best-effort client IP (first X-Forwarded-For hop set by the hosting proxy). */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || request.headers.get("x-real-ip")?.trim();
  return candidate && isIP(candidate) ? candidate : null;
}
