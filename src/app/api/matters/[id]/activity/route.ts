import { z } from "zod";
import { adminRoute } from "@/server/api-route";
import { json, readQuery } from "@/server/http";
import { listMatterActivity } from "@/server/services/activity";

const query = z.object({ limit: z.coerce.number().int().min(1).max(200).optional().default(50) });

export const GET = adminRoute<RouteContext<"/api/matters/[id]/activity">>(
  async (request, { params }) => {
    const { limit } = readQuery(request, query);
    return json({ items: await listMatterActivity((await params).id, limit) });
  },
);
