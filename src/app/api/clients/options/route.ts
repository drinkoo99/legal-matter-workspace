import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { listClientOptions } from "@/server/services/clients";

export const GET = adminRoute(async () => json({ items: await listClientOptions() }));
