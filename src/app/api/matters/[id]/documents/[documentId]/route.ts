import { documentUpdateSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { getDocument, updateDocument } from "@/server/services/documents";

export const GET = adminRoute<RouteContext<"/api/matters/[id]/documents/[documentId]">>(
  async (_request, { params }) => {
    const { id, documentId } = await params;
    return json(await getDocument(id, documentId));
  },
);

/** Rename or re-categorise a document (its versions never change). */
export const PATCH = adminRoute<RouteContext<"/api/matters/[id]/documents/[documentId]">>(
  async (request, { params }, auth) => {
    const { id, documentId } = await params;
    const input = await readJson(request, documentUpdateSchema);
    return json(await updateDocument(id, documentId, input, auth.admin));
  },
);
