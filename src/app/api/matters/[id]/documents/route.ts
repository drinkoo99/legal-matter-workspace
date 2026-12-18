import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { listDocuments } from "@/server/services/documents";

export const GET = adminRoute<RouteContext<"/api/matters/[id]/documents">>(
  async (_request, { params }) => json({ items: await listDocuments((await params).id) }),
);
