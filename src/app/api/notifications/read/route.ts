import { z } from "zod";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { listNotifications, markRead } from "@/server/services/notifications";

const schema = z.union([
  z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

/** Marks notifications as read: { ids: [...] } or { all: true }. */
export const POST = adminRoute(async (request) => {
  const body = await readJson(request, schema);
  await markRead("all" in body ? "all" : body.ids);
  return json(await listNotifications());
});
