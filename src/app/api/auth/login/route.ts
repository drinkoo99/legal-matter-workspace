import { loginSchema } from "@/lib/validation";
import { publicRoute } from "@/server/api-route";
import { readSessionToken, sessionCookie } from "@/server/auth/cookies";
import { clientIp } from "@/server/auth/request";
import { json, readJson } from "@/server/http";
import { login } from "@/server/services/auth";

export const POST = publicRoute(async (request) => {
  const input = await readJson(request, loginSchema);
  const result = await login(input, {
    ip: clientIp(request),
    userAgent: request.headers.get("user-agent"),
    currentToken: readSessionToken(request.headers.get("cookie")),
  });
  return json(
    { admin: result.admin },
    { headers: { "Set-Cookie": sessionCookie(result.token, result.expiresAt) } },
  );
});
