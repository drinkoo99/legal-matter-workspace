import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { listNotifications } from "@/server/services/notifications";

export const GET = adminRoute(async () => json(await listNotifications()));
