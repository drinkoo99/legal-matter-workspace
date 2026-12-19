import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { restoreDocument } from "@/server/services/documents";

export const POST = adminRoute<RouteContext<"/api/matters/[id]/documents/[documentId]/restore">>(
  async (_request, { params }, auth) => {
    const { id, documentId } = await params;
    return json(await restoreDocument(id, documentId, auth.admin));
  },
);
