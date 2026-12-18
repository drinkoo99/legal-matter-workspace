import { clientListQuerySchema, clientSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson, readQuery } from "@/server/http";
import { createClient, listClients } from "@/server/services/clients";

export const GET = adminRoute(async (request) =>
  json(await listClients(readQuery(request, clientListQuerySchema))),
);

export const POST = adminRoute(async (request) =>
  json(await createClient(await readJson(request, clientSchema)), { status: 201 }),
);
