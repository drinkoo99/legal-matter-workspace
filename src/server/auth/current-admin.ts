import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./cookies";
import { type AdminIdentity, validateSessionToken } from "./session";

/** The signed-in administrator for a Server Component render, or null. Validated in the database. */
export async function getCurrentAdmin(): Promise<AdminIdentity | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const auth = await validateSessionToken(
    token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined,
  );
  return auth?.admin ?? null;
}
