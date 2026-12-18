import { matterUpdateSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { getMatter, updateMatter } from "@/server/services/matters";

type Context = RouteContext<"/api/matters/[id]">;

export const GET = adminRoute<Context>(async (_request, { params }) =>
  json(await getMatter((await params).id)),
);

export const PATCH = adminRoute<Context>(async (request, { params }, auth) =>
  json(
    await updateMatter((await params).id, await readJson(request, matterUpdateSchema), auth.admin),
  ),
);
