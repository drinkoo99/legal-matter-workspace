import { adminRoute } from "@/server/api-route";
import { json } from "@/server/http";

export const GET = adminRoute(async (_request, _context, auth) => json({ admin: auth.admin }));
