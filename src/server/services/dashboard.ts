import "server-only";
import { addDays, todayIso } from "@/lib/dates";
import { db } from "@/server/db";
import { listRecentActivity } from "./activity";
import { fromDay, toDay } from "./shared";

/** Dashboard figures, all derived from current records (archived matters are excluded). */
export async function getDashboard() {
  const today = todayIso();
  const todayDate = fromDay(today);
  const weekEnd = fromDay(addDays(today, 7));
  const liveMatter = { archivedAt: null, status: { not: "CLOSED" as const } };

  const [openMatters, openTasks, overdueTasks, activeClients, deadlinesThisWeek] =
    await Promise.all([
      db.matter.count({ where: { archivedAt: null, status: "OPEN" } }),
      db.task.count({ where: { completedAt: null, matter: { archivedAt: null } } }),
      db.task.count({
        where: { completedAt: null, dueOn: { lt: todayDate }, matter: { archivedAt: null } },
      }),
      db.client.count({ where: { archivedAt: null } }),
      db.matterKeyDate.count({
        where: { isDeadline: true, date: { gte: todayDate, lt: weekEnd }, matter: liveMatter },
      }),
    ]);

  const [overdue, upcoming, recentMatters, activity] = await Promise.all([
    db.task.findMany({
      where: { completedAt: null, dueOn: { lt: todayDate }, matter: { archivedAt: null } },
      orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }],
      take: 6,
      select: {
        id: true,
        title: true,
        dueOn: true,
        matter: { select: { id: true, reference: true, client: { select: { name: true } } } },
      },
    }),
    db.matterKeyDate.findMany({
      where: { date: { gte: todayDate }, matter: liveMatter },
      orderBy: [{ date: "asc" }, { label: "asc" }],
      take: 6,
      select: {
        id: true,
        label: true,
        date: true,
        isDeadline: true,
        matter: { select: { id: true, reference: true } },
      },
    }),
    db.matter.findMany({
      where: { archivedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: {
        id: true,
        reference: true,
        title: true,
        status: true,
        updatedAt: true,
        client: { select: { name: true } },
      },
    }),
    listRecentActivity(8),
  ]);

  return {
    today,
    counts: { openMatters, openTasks, overdueTasks, activeClients, deadlinesThisWeek },
    overdueTasks: overdue.map((t) => ({ ...t, dueOn: t.dueOn ? toDay(t.dueOn) : null })),
    upcomingDates: upcoming.map((k) => ({ ...k, date: toDay(k.date) })),
    recentMatters: recentMatters.map((m) => ({ ...m, updatedAt: m.updatedAt.toISOString() })),
    activity,
  };
}
export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;
