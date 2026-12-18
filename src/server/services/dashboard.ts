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

  const openSignature = {
    status: { in: ["SENT" as const, "VIEWED" as const, "STARTED" as const] },
    expiresAt: { gt: new Date() },
    document: { matter: { archivedAt: null } },
  };
  const [
    openMatters,
    openTasks,
    overdueTasks,
    activeClients,
    deadlinesThisWeek,
    needsReview,
    awaitingSignature,
  ] = await Promise.all([
    db.matter.count({ where: { archivedAt: null, status: "OPEN" } }),
    db.task.count({ where: { completedAt: null, matter: { archivedAt: null } } }),
    db.task.count({
      where: { completedAt: null, dueOn: { lt: todayDate }, matter: { archivedAt: null } },
    }),
    db.client.count({ where: { archivedAt: null } }),
    db.matterKeyDate.count({
      where: { isDeadline: true, date: { gte: todayDate, lt: weekEnd }, matter: liveMatter },
    }),
    db.documentRequest.count({ where: { status: "NEEDS_REVIEW", matter: { archivedAt: null } } }),
    db.signatureRequest.count({ where: openSignature }),
  ]);

  const [reviews, signing] = await Promise.all([
    db.documentRequest.findMany({
      where: { status: "NEEDS_REVIEW", matter: { archivedAt: null } },
      orderBy: { submittedAt: "asc" },
      take: 5,
      select: {
        id: true,
        title: true,
        submittedAt: true,
        matter: { select: { id: true, reference: true, client: { select: { name: true } } } },
      },
    }),
    db.signatureRequest.findMany({
      where: openSignature,
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: {
        id: true,
        status: true,
        signerName: true,
        sentAt: true,
        viewedAt: true,
        startedAt: true,
        document: { select: { title: true, matter: { select: { id: true, reference: true } } } },
        version: { select: { versionNumber: true } },
      },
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
    counts: {
      openMatters,
      openTasks,
      overdueTasks,
      activeClients,
      deadlinesThisWeek,
      needsReview,
      awaitingSignature,
    },
    reviews: reviews.map((r) => ({
      id: r.id,
      title: r.title,
      submittedAt: r.submittedAt?.toISOString() ?? null,
      matter: { id: r.matter.id, reference: r.matter.reference, clientName: r.matter.client.name },
    })),
    signing: signing.map((r) => ({
      id: r.id,
      status: r.status,
      signerName: r.signerName,
      documentTitle: r.document.title,
      versionNumber: r.version.versionNumber,
      matter: r.document.matter,
      lastActivity: (r.startedAt ?? r.viewedAt ?? r.sentAt)?.toISOString() ?? null,
    })),
    overdueTasks: overdue.map((t) => ({ ...t, dueOn: t.dueOn ? toDay(t.dueOn) : null })),
    upcomingDates: upcoming.map((k) => ({ ...k, date: toDay(k.date) })),
    recentMatters: recentMatters.map((m) => ({ ...m, updatedAt: m.updatedAt.toISOString() })),
    activity,
  };
}
export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;
