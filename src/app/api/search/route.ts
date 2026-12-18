import { searchQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readQuery } from "@/server/http";
import { search } from "@/server/services/search";

export const GET = adminRoute(async (request) => {
  const { q } = readQuery(request, searchQuerySchema);
  return json(await search(q));
});
