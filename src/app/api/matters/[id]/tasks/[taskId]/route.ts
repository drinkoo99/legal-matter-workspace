import { taskUpdateSchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson } from "@/server/http";
import { updateTask } from "@/server/services/tasks";

export const PATCH = adminRoute<RouteContext<"/api/matters/[id]/tasks/[taskId]">>(
  async (request, { params }, auth) => {
    const { id, taskId } = await params;
    return json(
      await updateTask(id, taskId, await readJson(request, taskUpdateSchema), auth.admin),
    );
  },
);
