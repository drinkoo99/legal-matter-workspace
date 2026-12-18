import { noteSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { createNote, listNotes } from "@/server/services/notes";

type Context = RouteContext<"/api/matters/[id]/notes">;

export const GET = adminRoute<Context>(async (_request, { params }) =>
  json({ items: await listNotes((await params).id) }),
);

export const POST = adminRoute<Context>(async (request, { params }, auth) =>
  json(await createNote((await params).id, await readJson(request, noteSchema), auth.admin), {
    status: 201,
  }),
);
