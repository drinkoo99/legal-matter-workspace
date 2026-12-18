import { uploadRequestSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { createUpload } from "@/server/services/documents";

/** Step 1: returns a signed URL the browser uploads the PDF to directly. */
export const POST = adminRoute<RouteContext<"/api/matters/[id]/documents/uploads">>(
  async (request, { params }, auth) =>
    json(
      await createUpload(
        (await params).id,
        await readJson(request, uploadRequestSchema),
        auth.admin,
      ),
      {
        status: 201,
      },
    ),
);
