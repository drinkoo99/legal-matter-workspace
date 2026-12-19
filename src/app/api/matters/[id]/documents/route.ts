import { documentListQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readQuery } from "@/server/http";
import { listDocuments } from "@/server/services/documents";

export const GET = adminRoute<RouteContext<"/api/matters/[id]/documents">>(
  async (request, { params }) => {
    const { archived } = readQuery(request, documentListQuerySchema);
    return json({
      items: await listDocuments((await params).id, { archived: archived === "true" }),
    });
  },
);
