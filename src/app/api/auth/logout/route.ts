import { publicRoute } from "@/server/api-route";
import { clearedSessionCookie, readSessionToken } from "@/server/auth/cookies";
import { validateSessionToken } from "@/server/auth/session";
import { json } from "@/server/http";
import { logout } from "@/server/services/auth";

// Revokes the presented session (if it is still valid) and always clears the cookie.
export const POST = publicRoute(async (request) => {
  const auth = await validateSessionToken(readSessionToken(request.headers.get("cookie")));
  if (auth) await logout(auth.sessionId);
  return json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } });
});
