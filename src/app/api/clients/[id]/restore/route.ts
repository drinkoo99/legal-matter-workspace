import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { restoreClient } from "@/server/services/clients";

export const POST = adminRoute<RouteContext<"/api/clients/[id]/restore">>(
  async (_request, { params }) => json(await restoreClient((await params).id)),
);
