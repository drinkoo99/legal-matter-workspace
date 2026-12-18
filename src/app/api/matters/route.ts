import { matterCreateSchema, matterListQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson, readQuery } from "@/server/http";
import { createMatter, listMatters } from "@/server/services/matters";

export const GET = adminRoute(async (request) =>
  json(await listMatters(readQuery(request, matterListQuerySchema))),
);

export const POST = adminRoute(async (request, _context, auth) =>
  json(await createMatter(await readJson(request, matterCreateSchema), auth.admin), {
    status: 201,
  }),
);
