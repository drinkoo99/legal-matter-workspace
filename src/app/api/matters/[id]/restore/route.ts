import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { restoreMatter } from "@/server/services/matters";

export const POST = adminRoute<RouteContext<"/api/matters/[id]/restore">>(
  async (_request, { params }, auth) => json(await restoreMatter((await params).id, auth.admin)),
);
