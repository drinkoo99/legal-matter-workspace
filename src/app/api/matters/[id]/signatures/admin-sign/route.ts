import { adminSignSchema } from "@/lib/signing";
import { adminRoute } from "@/server/api-route";
import { clientIp } from "@/server/auth/request";
import { json, readJson } from "@/server/http";
import { adminSign } from "@/server/services/signatures";

/** The signed-in administrator signs a version (their current session is recorded). */
export const POST = adminRoute<RouteContext<"/api/matters/[id]/signatures/admin-sign">>(
  async (request, { params }, auth) =>
    json(
      await adminSign((await params).id, await readJson(request, adminSignSchema), auth, {
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent"),
      }),
      { status: 201 },
    ),
);

/** PDF validation or stamping can take a few seconds on large files. */
export const maxDuration = 60;
