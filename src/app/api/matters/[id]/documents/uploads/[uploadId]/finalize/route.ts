import { uploadFinalizeSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { finalizeUpload } from "@/server/services/documents";

/** Step 2: validates the uploaded bytes and records the document version. Safe to retry. */
export const POST = adminRoute<
  RouteContext<"/api/matters/[id]/documents/uploads/[uploadId]/finalize">
>(async (request, { params }, auth) => {
  const { id, uploadId } = await params;
  return json(
    await finalizeUpload(id, uploadId, await readJson(request, uploadFinalizeSchema), auth.admin),
  );
});

/** PDF validation or stamping can take a few seconds on large files. */
export const maxDuration = 60;
