import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { archiveDocument } from "@/server/services/documents";

export const POST = adminRoute<RouteContext<"/api/matters/[id]/documents/[documentId]/archive">>(
  async (_request, { params }, auth) => {
    const { id, documentId } = await params;
    return json(await archiveDocument(id, documentId, auth.admin));
  },
);
