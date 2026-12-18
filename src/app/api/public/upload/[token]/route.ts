import { publicRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { viewClientRequest } from "@/server/services/document-requests";

/** Public: what the client may see through an upload link (no account). */
export const GET = publicRoute<RouteContext<"/api/public/upload/[token]">>(
  async (_request, { params }) => json(await viewClientRequest((await params).token)),
);
