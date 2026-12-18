import { clientUploadRequestSchema } from "@/lib/validation";
import { publicRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { createClientUpload } from "@/server/services/document-requests";

/** Public: a signed URL to upload the requested PDF to (the link is the credential). */
export const POST = publicRoute<RouteContext<"/api/public/upload/[token]/uploads">>(
  async (request, { params }) =>
    json(
      await createClientUpload(
        (await params).token,
        await readJson(request, clientUploadRequestSchema),
      ),
      { status: 201 },
    ),
);
