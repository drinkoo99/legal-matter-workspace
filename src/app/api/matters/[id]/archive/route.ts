import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { archiveMatter } from "@/server/services/matters";

export const POST = adminRoute<RouteContext<"/api/matters/[id]/archive">>(
  async (_request, { params }, auth) => json(await archiveMatter((await params).id, auth.admin)),
);
