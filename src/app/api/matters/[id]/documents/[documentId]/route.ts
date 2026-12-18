import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { getDocument } from "@/server/services/documents";

export const GET = adminRoute<RouteContext<"/api/matters/[id]/documents/[documentId]">>(
  async (_request, { params }) => {
    const { id, documentId } = await params;
    return json(await getDocument(id, documentId));
  },
);
