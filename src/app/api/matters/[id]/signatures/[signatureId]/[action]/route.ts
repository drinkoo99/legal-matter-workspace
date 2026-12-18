import { z } from "zod";
import { adminRoute } from "@/server/api-route";
import { deliverSoon } from "@/server/email/outbox";
import { json, notFound } from "@/server/http";
import { remindSignature, resendSignature, revokeSignature } from "@/server/services/signatures";

const actions = z.enum(["revoke", "resend", "remind"]);

/** revoke · resend (new link, old one stops working) · remind (same link, once a day) */
export const POST = adminRoute<RouteContext<"/api/matters/[id]/signatures/[signatureId]/[action]">>(
  async (_request, { params }, auth) => {
    const { id, signatureId, action } = await params;
    const parsed = actions.safeParse(action);
    if (!parsed.success) throw notFound("Action");
    const result =
      parsed.data === "revoke"
        ? await revokeSignature(id, signatureId, auth)
        : parsed.data === "resend"
          ? await resendSignature(id, signatureId, auth)
          : await remindSignature(id, signatureId, auth);
    deliverSoon();
    return json(result);
  },
);
