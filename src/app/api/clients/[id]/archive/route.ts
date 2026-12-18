import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { archiveClient } from "@/server/services/clients";

export const POST = adminRoute<RouteContext<"/api/clients/[id]/archive">>(
  async (_request, { params }) => json(await archiveClient((await params).id)),
);
