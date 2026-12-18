import { fileUrlQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readQuery } from "@/server/http";
import { createVersionUrl } from "@/server/services/documents";

/** A short-lived signed URL to preview (inline) or download (attachment) one version. */
export const GET = adminRoute<
  RouteContext<"/api/matters/[id]/documents/[documentId]/versions/[versionId]/url">
>(async (request, { params }) => {
  const { id, documentId, versionId } = await params;
  const { disposition } = readQuery(request, fileUrlQuerySchema);
  return json(await createVersionUrl(id, documentId, versionId, disposition));
});
