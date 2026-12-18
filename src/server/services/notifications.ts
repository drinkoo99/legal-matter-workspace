import "server-only";
import { db } from "@/server/db";

/**
 * In-app notifications for the firm: one per client-originated event (a client uploaded a
 * document, signed one), created in the same transaction as that event.
 */
export type NotificationItem = {
  id: string;
  title: string;
  href: string;
  readAt: string | null;
  createdAt: string;
  matterReference: string;
};

export async function listNotifications(
  limit = 30,
): Promise<{ items: NotificationItem[]; unread: number }> {
  const [rows, unread] = await Promise.all([
    db.notification.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        href: true,
        readAt: true,
        createdAt: true,
        activityEvent: { select: { matter: { select: { reference: true } } } },
      },
    }),
    db.notification.count({ where: { readAt: null } }),
  ]);
  return {
    unread,
    items: rows.map((n) => ({
      id: n.id,
      title: n.title,
      href: n.href,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      matterReference: n.activityEvent.matter.reference,
    })),
  };
}

/** Marks the given notifications (or all) as read. Already-read ones keep their time. */
export async function markRead(ids: string[] | "all"): Promise<number> {
  const result = await db.notification.updateMany({
    where: { readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
  return result.count;
}
