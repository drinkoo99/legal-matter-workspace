import { documentIndexQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readQuery } from "@/server/http";
import { listDocumentIndex } from "@/server/services/document-index";

export const GET = adminRoute(async (request) =>
  json(await listDocumentIndex(readQuery(request, documentIndexQuerySchema))),
);
