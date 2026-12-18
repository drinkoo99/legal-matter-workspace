import { documentRequestSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { deliverSoon } from "@/server/email/outbox";
import { json, readJson } from "@/server/http";
import { createRequest, listRequests } from "@/server/services/document-requests";

type Context = RouteContext<"/api/matters/[id]/requests">;

export const GET = adminRoute<Context>(async (_request, { params }) =>
  json({ items: await listRequests((await params).id) }),
);

export const POST = adminRoute<Context>(async (request, { params }, auth) => {
  const created = await createRequest(
    (await params).id,
    await readJson(request, documentRequestSchema),
    auth.admin,
  );
  deliverSoon();
  return json(created, { status: 201 });
});
