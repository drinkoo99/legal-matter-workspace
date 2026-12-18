import { requestActionSchema, reviewNoteSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { deliverSoon } from "@/server/email/outbox";
import { json, notFound, readJson } from "@/server/http";
import {
  acceptRequest,
  cancelRequest,
  reissueRequestLink,
  remindRequest,
  requestChanges,
} from "@/server/services/document-requests";

/** accept · changes (with a mandatory note) · cancel · reissue (new link) · remind */
export const POST = adminRoute<RouteContext<"/api/matters/[id]/requests/[requestId]/[action]">>(
  async (request, { params }, auth) => {
    const { id, requestId, action } = await params;
    const parsed = requestActionSchema.safeParse(action);
    if (!parsed.success) throw notFound("Action");
    const result =
      parsed.data === "accept"
        ? await acceptRequest(id, requestId, auth.admin)
        : parsed.data === "changes"
          ? await requestChanges(
              id,
              requestId,
              (await readJson(request, reviewNoteSchema)).note,
              auth.admin,
            )
          : parsed.data === "cancel"
            ? await cancelRequest(id, requestId, auth.admin)
            : parsed.data === "reissue"
              ? await reissueRequestLink(id, requestId, auth.admin)
              : await remindRequest(id, requestId, auth.admin);
    deliverSoon();
    return json(result);
  },
);
