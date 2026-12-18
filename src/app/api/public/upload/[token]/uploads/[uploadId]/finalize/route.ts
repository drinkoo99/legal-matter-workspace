import { publicRoute } from "@/server/api-route";
import { deliverSoon } from "@/server/email/outbox";
import { json } from "@/server/http";
import { finalizeClientUpload } from "@/server/services/document-requests";

/** Public: validates and records the client's upload. Safe to retry. */
export const POST = publicRoute<
  RouteContext<"/api/public/upload/[token]/uploads/[uploadId]/finalize">
>(async (_request, { params }) => {
  const { token, uploadId } = await params;
  const view = await finalizeClientUpload(token, uploadId);
  deliverSoon();
  return json(view);
});

/** PDF validation or stamping can take a few seconds on large files. */
export const maxDuration = 60;
