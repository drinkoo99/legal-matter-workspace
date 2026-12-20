import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { todayIso } from "@/lib/dates";
import type { MatterPriority, MatterStatus } from "@/lib/domain";
import type {
  KeyDateInput,
  MatterCreateInput,
  MatterListQuery,
  MatterUpdateInput,
} from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { db } from "@/server/db";
import { ApiError, conflict, notFound } from "@/server/http";
import { assertId, fromDay, lockMatter, orNull, recordActivity, toDay, type Tx } from "./shared";

export type MatterListItem = {
  id: string;
  reference: string;
  title: string;
  practiceArea: string;
  status: MatterStatus;
  priority: MatterPriority;
  client: { id: string; name: string };
  nextDeadline: { label: string; date: string } | null;
  archivedAt: string | null;
  updatedAt: string;
};

export type KeyDate = { id: string; label: string; date: string; isDeadline: boolean };

export type MatterDetail = {
  id: string;
  reference: string;
  title: string;
  description: string | null;
  practiceArea: string;
  status: MatterStatus;
  priority: MatterPriority;
  openedOn: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { name: string };
  client: {
    id: string;
    name: string;
    contactName: string;
    contactTitle: string | null;
    email: string;
    phone: string | null;
    address: string | null;
    archivedAt: string | null;
  };
  keyDates: KeyDate[];
  taskCounts: { open: number; completed: number; overdue: number };
};

function orderFor(query: MatterListQuery): Prisma.MatterOrderByWithRelationInput[] {
  const dir = query.dir;
  switch (query.sort) {
    case "reference":
      return [{ reference: dir ?? "asc" }];
    case "title":
      return [{ title: dir ?? "asc" }, { reference: "asc" }];
    case "client":
      return [{ client: { name: dir ?? "asc" } }, { reference: "asc" }];
    case "priority":
      return [{ priority: dir ?? "desc" }, { updatedAt: "desc" }];
    case "opened":
      return [{ openedOn: dir ?? "desc" }, { reference: "desc" }];
    default:
      return [{ updatedAt: dir ?? "desc" }, { reference: "desc" }];
  }
}

export async function listMatters(query: MatterListQuery) {
  const today = fromDay(todayIso());
  const contains = query.q ? { contains: query.q, mode: "insensitive" as const } : undefined;
  const where: Prisma.MatterWhereInput = {
    ...(query.archived !== "true" && { archivedAt: null }),
    ...(query.status && { status: query.status }),
    ...(query.priority && { priority: query.priority }),
    ...(query.practiceArea && { practiceArea: query.practiceArea }),
    ...(query.clientId && { clientId: query.clientId }),
    ...(contains && {
      OR: [{ reference: contains }, { title: contains }, { client: { name: contains } }],
    }),
  };
  const [rows, total, openCount, areas] = await Promise.all([
    db.matter.findMany({
      where,
      orderBy: orderFor(query),
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        reference: true,
        title: true,
        practiceArea: true,
        status: true,
        priority: true,
        archivedAt: true,
        updatedAt: true,
        client: { select: { id: true, name: true } },
        keyDates: {
          where: { isDeadline: true, date: { gte: today } },
          orderBy: { date: "asc" },
          take: 1,
          select: { label: true, date: true },
        },
      },
    }),
    db.matter.count({ where }),
    db.matter.count({ where: { status: "OPEN", archivedAt: null } }),
    db.matter.findMany({
      distinct: ["practiceArea"],
      orderBy: { practiceArea: "asc" },
      select: { practiceArea: true },
    }),
  ]);
  const items: MatterListItem[] = rows.map((m) => ({
    id: m.id,
    reference: m.reference,
    title: m.title,
    practiceArea: m.practiceArea,
    status: m.status,
    priority: m.priority,
    client: m.client,
    nextDeadline: m.keyDates[0]
      ? { label: m.keyDates[0].label, date: toDay(m.keyDates[0].date) }
      : null,
    archivedAt: m.archivedAt?.toISOString() ?? null,
    updatedAt: m.updatedAt.toISOString(),
  }));
  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    openCount,
    practiceAreas: areas.map((a) => a.practiceArea),
  };
}

export async function getMatter(id: string): Promise<MatterDetail> {
  assertId(id, "Matter");
  const today = fromDay(todayIso());
  const [matter, open, completed, overdue] = await Promise.all([
    db.matter.findUnique({
      where: { id },
      select: {
        id: true,
        reference: true,
        title: true,
        description: true,
        practiceArea: true,
        status: true,
        priority: true,
        openedOn: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
        createdBy: { select: { name: true } },
        client: {
          select: {
            id: true,
            name: true,
            contactName: true,
            contactTitle: true,
            email: true,
            phone: true,
            address: true,
            archivedAt: true,
          },
        },
        keyDates: {
          orderBy: [{ date: "asc" }, { label: "asc" }],
          select: { id: true, label: true, date: true, isDeadline: true },
        },
      },
    }),
    db.task.count({ where: { matterId: id, completedAt: null } }),
    db.task.count({ where: { matterId: id, completedAt: { not: null } } }),
    db.task.count({ where: { matterId: id, completedAt: null, dueOn: { lt: today } } }),
  ]);
  if (!matter) throw notFound("Matter");
  return {
    ...matter,
    openedOn: toDay(matter.openedOn),
    archivedAt: matter.archivedAt?.toISOString() ?? null,
    createdAt: matter.createdAt.toISOString(),
    updatedAt: matter.updatedAt.toISOString(),
    client: { ...matter.client, archivedAt: matter.client.archivedAt?.toISOString() ?? null },
    keyDates: matter.keyDates.map((k) => ({ ...k, date: toDay(k.date) })),
    taskCounts: { open, completed, overdue },
  };
}

/** Next reference for the current year, e.g. MAT-2026-015. Atomic: the counter row stays locked until commit. */
async function nextReference(tx: Tx): Promise<string> {
  const year = Number(todayIso().slice(0, 4));
  const rows = await tx.$queryRaw<{ last_value: number }[]>`
    INSERT INTO matter_reference_counters (year, last_value) VALUES (${year}, 1)
    ON CONFLICT (year) DO UPDATE SET last_value = matter_reference_counters.last_value + 1
    RETURNING last_value`;
  return `MAT-${year}-${String(rows[0].last_value).padStart(3, "0")}`;
}

const keyDateRows = (keyDates: KeyDateInput[]) =>
  keyDates.map((k) => ({ label: k.label, date: fromDay(k.date), isDeadline: k.isDeadline }));

export async function createMatter(input: MatterCreateInput, admin: AdminIdentity) {
  const id = await db.$transaction(async (tx) => {
    // FOR SHARE: the client cannot be archived while this matter is being opened.
    const client = await tx.$queryRaw<{ archived_at: Date | null }[]>`
      SELECT archived_at FROM clients WHERE id = ${input.clientId}::uuid FOR SHARE`;
    if (client.length === 0) {
      throw new ApiError(422, "Choose an existing client", "validation_error", {
        clientId: ["Choose an existing client"],
      });
    }
    if (client[0].archived_at) {
      throw new ApiError(422, "This client is archived", "validation_error", {
        clientId: ["This client is archived. Restore it first."],
      });
    }
    const reference = await nextReference(tx);
    const matter = await tx.matter.create({
      data: {
        reference,
        title: input.title,
        description: orNull(input.description),
        practiceArea: input.practiceArea,
        status: input.status,
        priority: input.priority,
        openedOn: fromDay(input.openedOn),
        clientId: input.clientId,
        createdById: admin.id,
        keyDates: { create: keyDateRows(input.keyDates) },
      },
      select: { id: true },
    });
    await recordActivity(tx, {
      matterId: matter.id,
      type: "MATTER_CREATED",
      admin,
      metadata: { reference, title: input.title },
    });
    return matter.id;
  });
  return getMatter(id);
}

const keyDateSignature = (k: { label: string; date: string; isDeadline: boolean }[]) =>
  JSON.stringify(
    k
      .map((x) => [x.date, x.label, x.isDeadline] as const)
      .sort((a, b) => (a.join("|") < b.join("|") ? -1 : 1)),
  );

export async function updateMatter(id: string, input: MatterUpdateInput, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, id);
    if (archived) throw conflict("This matter is archived. Restore it before editing.");
    const current = await tx.matter.findUniqueOrThrow({
      where: { id },
      select: {
        title: true,
        description: true,
        practiceArea: true,
        status: true,
        priority: true,
        openedOn: true,
        keyDates: { select: { label: true, date: true, isDeadline: true } },
      },
    });
    const next = {
      title: input.title,
      description: orNull(input.description),
      practiceArea: input.practiceArea,
      status: input.status,
      priority: input.priority,
      openedOn: input.openedOn,
    };
    const changes: string[] = [];
    if (next.title !== current.title) changes.push("title");
    if (next.description !== current.description) changes.push("description");
    if (next.practiceArea !== current.practiceArea) changes.push("practiceArea");
    if (next.status !== current.status) changes.push("status");
    if (next.priority !== current.priority) changes.push("priority");
    if (next.openedOn !== toDay(current.openedOn)) changes.push("openedOn");
    const keyDatesChanged =
      keyDateSignature(input.keyDates) !==
      keyDateSignature(current.keyDates.map((k) => ({ ...k, date: toDay(k.date) })));
    if (keyDatesChanged) changes.push("keyDates");
    if (changes.length === 0) return;

    await tx.matter.update({
      where: { id },
      data: { ...next, openedOn: fromDay(next.openedOn) },
    });
    if (keyDatesChanged) {
      await tx.matterKeyDate.deleteMany({ where: { matterId: id } });
      await tx.matterKeyDate.createMany({
        data: keyDateRows(input.keyDates).map((k) => ({ ...k, matterId: id })),
      });
    }
    await recordActivity(tx, {
      matterId: id,
      type: "MATTER_UPDATED",
      admin,
      metadata: {
        changes,
        ...(changes.includes("status") && { status: { from: current.status, to: next.status } }),
      },
    });
  });
  return getMatter(id);
}

/**
 * Archives a matter: it leaves the active lists and becomes read-only. Matters are never deleted.
 * Every client link of the matter that could still be used (upload, signing, signed copy) is
 * revoked in the same transaction, so an old email cannot act on an archived matter; requests,
 * signatures, documents and history are kept as they are. After a restore, the firm sends new
 * links (Reissue / Resend).
 */
export async function archiveMatter(id: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, id);
    if (archived) return;
    await tx.matter.update({ where: { id }, data: { archivedAt: new Date() } });
    const revoked = await tx.accessToken.updateMany({
      where: {
        revokedAt: null,
        consumedAt: null,
        OR: [{ documentRequest: { matterId: id } }, { signatureRequest: { matterId: id } }],
      },
      data: { revokedAt: new Date() },
    });
    await recordActivity(tx, {
      matterId: id,
      type: "MATTER_ARCHIVED",
      admin,
      metadata: { revokedLinks: revoked.count },
    });
  });
  return getMatter(id);
}

export async function restoreMatter(id: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, id);
    if (!archived) return;
    const client = await tx.matter.findUniqueOrThrow({
      where: { id },
      select: { client: { select: { archivedAt: true } } },
    });
    if (client.client.archivedAt) {
      throw conflict("This matter's client is archived. Restore the client first.");
    }
    await tx.matter.update({ where: { id }, data: { archivedAt: null } });
    await recordActivity(tx, {
      matterId: id,
      type: "MATTER_UPDATED",
      admin,
      metadata: { restored: true },
    });
  });
  return getMatter(id);
}
