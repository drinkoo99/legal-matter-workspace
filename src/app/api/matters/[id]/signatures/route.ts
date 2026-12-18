import { signatureRequestSchema } from "@/lib/signing";
import { adminRoute } from "@/server/api-route";
import { deliverSoon } from "@/server/email/outbox";
import { json, readJson } from "@/server/http";
import { createSignatureRequest, listSignatures } from "@/server/services/signatures";

type Context = RouteContext<"/api/matters/[id]/signatures">;

export const GET = adminRoute<Context>(async (_request, { params }) =>
  json({ items: await listSignatures((await params).id) }),
);

/** Requests the client's signature on one version, with the field placed by the admin. */
export const POST = adminRoute<Context>(async (request, { params }, auth) => {
  const created = await createSignatureRequest(
    (await params).id,
    await readJson(request, signatureRequestSchema),
    auth,
  );
  deliverSoon();
  return json(created, { status: 201 });
});

/** PDF validation or stamping can take a few seconds on large files. */
export const maxDuration = 60;
