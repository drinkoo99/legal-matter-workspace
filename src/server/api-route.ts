import "server-only";
import { unstable_rethrow } from "next/navigation";
import { assertSameOrigin, requireAdmin } from "@/server/auth/request";
import type { AuthContext } from "@/server/auth/session";
import { toErrorResponse } from "@/server/http";

type Handler<C> = (request: Request, context: C) => Promise<Response>;
type AdminHandler<C> = (request: Request, context: C, auth: AuthContext) => Promise<Response>;

/** Wraps a public route handler: same-origin check for mutations and JSON error responses. */
export function publicRoute<C>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      assertSameOrigin(request);
      return await handler(request, context);
    } catch (error) {
      // Next.js signals control flow (e.g. "this route is dynamic") by throwing; let it through.
      unstable_rethrow(error);
      return toErrorResponse(error);
    }
  };
}

/**
 * Wraps an admin route handler. Every admin endpoint independently checks the Origin of
 * state-changing requests and validates the session in the database before running.
 */
export function adminRoute<C>(handler: AdminHandler<C>): Handler<C> {
  return async (request, context) => {
    try {
      assertSameOrigin(request);
      const auth = await requireAdmin(request);
      return await handler(request, context, auth);
    } catch (error) {
      // Next.js signals control flow (e.g. "this route is dynamic") by throwing; let it through.
      unstable_rethrow(error);
      return toErrorResponse(error);
    }
  };
}
