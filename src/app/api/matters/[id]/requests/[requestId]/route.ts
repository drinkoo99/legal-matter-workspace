import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { getRequest } from "@/server/services/document-requests";

export const GET = adminRoute<RouteContext<"/api/matters/[id]/requests/[requestId]">>(
  async (_request, { params }) => {
    const { id, requestId } = await params;
    return json(await getRequest(id, requestId));
  },
);
