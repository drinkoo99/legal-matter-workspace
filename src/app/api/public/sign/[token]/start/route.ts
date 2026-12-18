import { publicRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { startSigning } from "@/server/services/signatures";

/** Public: the signer opened the signing sheet ("Started"). */
export const POST = publicRoute<RouteContext<"/api/public/sign/[token]/start">>(
  async (_request, { params }) => json(await startSigning((await params).token)),
);
