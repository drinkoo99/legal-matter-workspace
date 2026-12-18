import { publicRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { viewSigning } from "@/server/services/signatures";

/** Public: the signing request behind a link. The first visit records "Viewed". */
export const GET = publicRoute<RouteContext<"/api/public/sign/[token]">>(
  async (_request, { params }) => json(await viewSigning((await params).token)),
);
