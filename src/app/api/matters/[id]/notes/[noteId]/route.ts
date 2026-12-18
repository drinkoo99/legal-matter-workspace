import { noteSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { updateNote } from "@/server/services/notes";

export const PATCH = adminRoute<RouteContext<"/api/matters/[id]/notes/[noteId]">>(
  async (request, { params }, auth) => {
    const { id, noteId } = await params;
    return json(await updateNote(id, noteId, await readJson(request, noteSchema), auth.admin));
  },
);
