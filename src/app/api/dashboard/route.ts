import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";
import { getDashboard } from "@/server/services/dashboard";

export const GET = adminRoute(async () => json(await getDashboard()));
