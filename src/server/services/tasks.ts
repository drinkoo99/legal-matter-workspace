import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { todayIso } from "@/lib/dates";
import type { TaskFilter } from "@/lib/domain";
import type { TaskCreateInput, TaskUpdateInput } from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/http";
import { assertId, fromDay, lockMatter, orNull, recordActivity, toDay } from "./shared";

export type TaskItem = {
  id: string;
  title: string;
  dueOn: string | null;
  completedAt: string | null;
  createdAt: string;
  overdue: boolean;
};

const select = {
  id: true,
  title: true,
  dueOn: true,
  completedAt: true,
  createdAt: true,
} satisfies Prisma.TaskSelect;

function toItem(t: Prisma.TaskGetPayload<{ select: typeof select }>, today: string): TaskItem {
  const dueOn = t.dueOn ? toDay(t.dueOn) : null;
  return {
    id: t.id,
    title: t.title,
    dueOn,
    completedAt: t.completedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    overdue: !t.completedAt && dueOn !== null && dueOn < today,
  };
}

async function assertMatterExists(matterId: string) {
  assertId(matterId, "Matter");
  const found = await db.matter.findUnique({ where: { id: matterId }, select: { id: true } });
  if (!found) throw notFound("Matter");
}

export async function listTasks(matterId: string, filter: TaskFilter): Promise<TaskItem[]> {
  await assertMatterExists(matterId);
  const today = todayIso();
  const where: Prisma.TaskWhereInput = { matterId };
  if (filter === "open") where.completedAt = null;
  if (filter === "completed") where.completedAt = { not: null };
  if (filter === "overdue")
    Object.assign(where, { completedAt: null, dueOn: { lt: fromDay(today) } });
  const rows = await db.task.findMany({
    where,
    select,
    orderBy: [
      { completedAt: { sort: "desc", nulls: "first" } },
      { dueOn: { sort: "asc", nulls: "last" } },
      { createdAt: "asc" },
    ],
  });
  // Open tasks first (by due date), then completed tasks, most recently completed first.
  const items = rows.map((t) => toItem(t, today));
  return [...items.filter((t) => !t.completedAt), ...items.filter((t) => t.completedAt)];
}

export async function createTask(matterId: string, input: TaskCreateInput, admin: AdminIdentity) {
  const task = await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, matterId);
    if (archived) throw conflict("This matter is archived. Restore it to add tasks.");
    const created = await tx.task.create({
      data: {
        matterId,
        title: input.title,
        dueOn: orNull(input.dueOn) ? fromDay(input.dueOn) : null,
        createdById: admin.id,
      },
      select,
    });
    await recordActivity(tx, {
      matterId,
      type: "TASK_CREATED",
      admin,
      taskId: created.id,
      metadata: { title: created.title },
    });
    await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    return created;
  });
  return toItem(task, todayIso());
}

/**
 * Edits, completes or reopens a task. The task is looked up within the given matter, so a task
 * id from another matter is "not found". Each kind of change writes one activity event.
 */
export async function updateTask(
  matterId: string,
  taskId: string,
  input: TaskUpdateInput,
  admin: AdminIdentity,
) {
  assertId(taskId, "Task");
  const task = await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, matterId);
    const current = await tx.task.findFirst({ where: { id: taskId, matterId }, select });
    if (!current) throw notFound("Task");
    if (archived) throw conflict("This matter is archived. Restore it to change tasks.");

    const data: Prisma.TaskUpdateInput = {};
    const changes: string[] = [];
    if (input.title !== undefined && input.title !== current.title) {
      data.title = input.title;
      changes.push("title");
    }
    if (input.dueOn !== undefined) {
      const due = orNull(input.dueOn);
      if (due !== (current.dueOn ? toDay(current.dueOn) : null)) {
        data.dueOn = due ? fromDay(due) : null;
        changes.push("dueOn");
      }
    }
    let completion: "TASK_COMPLETED" | "TASK_REOPENED" | null = null;
    if (input.completed === true && !current.completedAt) {
      data.completedAt = new Date();
      completion = "TASK_COMPLETED";
    } else if (input.completed === false && current.completedAt) {
      data.completedAt = null;
      completion = "TASK_REOPENED";
    }
    if (changes.length === 0 && !completion) return current;

    const updated = await tx.task.update({ where: { id: taskId }, data, select });
    if (changes.length > 0) {
      await recordActivity(tx, {
        matterId,
        type: "TASK_UPDATED",
        admin,
        taskId,
        metadata: { title: updated.title, changes },
      });
    }
    if (completion) {
      await recordActivity(tx, {
        matterId,
        type: completion,
        admin,
        taskId,
        metadata: { title: updated.title },
      });
    }
    await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    return updated;
  });
  return toItem(task, todayIso());
}
