import { publicRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { signingDocumentUrl } from "@/server/services/signatures";

/** Public: a 60-second URL for the document to review, or the signed copy once signed. */
export const GET = publicRoute<RouteContext<"/api/public/sign/[token]/document">>(
  async (request, { params }) => {
    const download = new URL(request.url).searchParams.get("download") === "1";
    return json(await signingDocumentUrl((await params).token, download));
  },
);
