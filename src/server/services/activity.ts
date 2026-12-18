import "server-only";
import { db } from "@/server/db";
import { notFound } from "@/server/http";
import { assertId } from "./shared";

export type ActivityItem = {
  id: string;
  type: string;
  actorLabel: string;
  createdAt: string;
  metadata: Record<string, unknown>;
  task: { title: string } | null;
  matter: { id: string; reference: string; title: string };
};

const select = {
  id: true,
  type: true,
  actorLabel: true,
  createdAt: true,
  metadata: true,
  task: { select: { title: true } },
  matter: { select: { id: true, reference: true, title: true } },
} as const;

type Row = {
  id: string;
  type: string;
  actorLabel: string;
  createdAt: Date;
  metadata: unknown;
  task: { title: string } | null;
  matter: { id: string; reference: string; title: string };
};

export const toActivityItem = (e: Row): ActivityItem => ({
  id: e.id,
  type: e.type,
  actorLabel: e.actorLabel,
  createdAt: e.createdAt.toISOString(),
  metadata: (e.metadata ?? {}) as Record<string, unknown>,
  task: e.task,
  matter: e.matter,
});

export async function listMatterActivity(matterId: string, limit: number): Promise<ActivityItem[]> {
  assertId(matterId, "Matter");
  const matter = await db.matter.findUnique({ where: { id: matterId }, select: { id: true } });
  if (!matter) throw notFound("Matter");
  const rows = await db.activityEvent.findMany({
    where: { matterId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select,
  });
  return rows.map(toActivityItem);
}

export async function listRecentActivity(limit: number): Promise<ActivityItem[]> {
  const rows = await db.activityEvent.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select,
  });
  return rows.map(toActivityItem);
}
