import { clientSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { getClient, updateClient } from "@/server/services/clients";

type Context = RouteContext<"/api/clients/[id]">;

export const GET = adminRoute<Context>(async (_request, { params }) =>
  json(await getClient((await params).id)),
);

export const PATCH = adminRoute<Context>(async (request, { params }) =>
  json(await updateClient((await params).id, await readJson(request, clientSchema))),
);
