import { taskCreateSchema, taskListQuerySchema } from "@/lib/validation";
import { adminRoute } from "@/server/api-route";
import { json, readJson, readQuery } from "@/server/http";
import { createTask, listTasks } from "@/server/services/tasks";

type Context = RouteContext<"/api/matters/[id]/tasks">;

export const GET = adminRoute<Context>(async (request, { params }) => {
  const { filter } = readQuery(request, taskListQuerySchema);
  return json({ items: await listTasks((await params).id, filter) });
});

export const POST = adminRoute<Context>(async (request, { params }, auth) =>
  json(await createTask((await params).id, await readJson(request, taskCreateSchema), auth.admin), {
    status: 201,
  }),
);
