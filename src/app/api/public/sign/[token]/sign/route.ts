import { signatureInputSchema } from "@/lib/signing";
import { publicRoute } from "@/server/api-route";
import { clientIp } from "@/server/auth/request";
import { deliverSoon } from "@/server/email/outbox";
import { json, readJson } from "@/server/http";
import { signAsClient } from "@/server/services/signatures";

/** Public: signs the document (consent required). Safe to retry. */
export const POST = publicRoute<RouteContext<"/api/public/sign/[token]/sign">>(
  async (request, { params }) => {
    const view = await signAsClient(
      (await params).token,
      await readJson(request, signatureInputSchema),
      {
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent"),
      },
    );
    deliverSoon();
    return json(view);
  },
);

/** PDF validation or stamping can take a few seconds on large files. */
export const maxDuration = 60;
