import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ClientInput, ClientListQuery } from "@/lib/validation";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/http";
import { assertId, orNull, toDay, type Tx } from "./shared";

export type ClientSummary = {
  id: string;
  name: string;
  contactName: string;
  contactTitle: string | null;
  email: string;
  phone: string | null;
  activeMatters: number;
  archivedAt: string | null;
  updatedAt: string;
};

export type ClientDetail = ClientSummary & {
  address: string | null;
  createdAt: string;
  matters: {
    id: string;
    reference: string;
    title: string;
    status: string;
    priority: string;
    practiceArea: string;
    openedOn: string;
    archivedAt: string | null;
    updatedAt: string;
  }[];
};

const summarySelect = {
  id: true,
  name: true,
  contactName: true,
  contactTitle: true,
  email: true,
  phone: true,
  archivedAt: true,
  updatedAt: true,
  _count: { select: { matters: { where: { archivedAt: null } } } },
} satisfies Prisma.ClientSelect;

type SummaryRow = Prisma.ClientGetPayload<{ select: typeof summarySelect }>;

const toSummary = (c: SummaryRow): ClientSummary => ({
  id: c.id,
  name: c.name,
  contactName: c.contactName,
  contactTitle: c.contactTitle,
  email: c.email,
  phone: c.phone,
  activeMatters: c._count.matters,
  archivedAt: c.archivedAt?.toISOString() ?? null,
  updatedAt: c.updatedAt.toISOString(),
});

const data = (input: ClientInput) => ({
  name: input.name,
  contactName: input.contactName,
  contactTitle: orNull(input.contactTitle),
  email: input.email.toLowerCase(),
  phone: orNull(input.phone),
  address: orNull(input.address),
});

export async function listClients(query: ClientListQuery) {
  const contains = query.q ? { contains: query.q, mode: "insensitive" as const } : undefined;
  const where: Prisma.ClientWhereInput = {
    archivedAt: query.archived === "true" ? { not: null } : null,
    ...(contains && {
      OR: [{ name: contains }, { contactName: contains }, { email: contains }],
    }),
  };
  const orderBy: Prisma.ClientOrderByWithRelationInput[] =
    query.sort === "updated"
      ? [{ updatedAt: "desc" }, { id: "asc" }]
      : query.sort === "created"
        ? [{ createdAt: "desc" }, { id: "asc" }]
        : [{ name: "asc" }, { id: "asc" }];
  const [rows, total] = await Promise.all([
    db.client.findMany({
      where,
      orderBy,
      select: summarySelect,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    db.client.count({ where }),
  ]);
  return { items: rows.map(toSummary), total, page: query.page, pageSize: query.pageSize };
}

export async function getClient(id: string): Promise<ClientDetail> {
  assertId(id, "Client");
  const client = await db.client.findUnique({
    where: { id },
    select: {
      ...summarySelect,
      address: true,
      createdAt: true,
      matters: {
        orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }],
        select: {
          id: true,
          reference: true,
          title: true,
          status: true,
          priority: true,
          practiceArea: true,
          openedOn: true,
          archivedAt: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!client) throw notFound("Client");
  return {
    ...toSummary(client),
    address: client.address,
    createdAt: client.createdAt.toISOString(),
    matters: client.matters.map((m) => ({
      ...m,
      openedOn: toDay(m.openedOn),
      archivedAt: m.archivedAt?.toISOString() ?? null,
      updatedAt: m.updatedAt.toISOString(),
    })),
  };
}

export async function createClient(input: ClientInput): Promise<ClientDetail> {
  const client = await db.client.create({ data: data(input), select: { id: true } });
  return getClient(client.id);
}

/** Locks a client row; returns whether it is archived. */
async function lockClient(tx: Tx, id: string): Promise<{ archived: boolean }> {
  assertId(id, "Client");
  const rows = await tx.$queryRaw<{ archived_at: Date | null }[]>`
    SELECT archived_at FROM clients WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Client");
  return { archived: rows[0].archived_at !== null };
}

export async function updateClient(id: string, input: ClientInput): Promise<ClientDetail> {
  await db.$transaction(async (tx) => {
    const { archived } = await lockClient(tx, id);
    if (archived) throw conflict("This client is archived. Restore it before editing.");
    await tx.client.update({ where: { id }, data: data(input) });
  });
  return getClient(id);
}

/**
 * Archives a client. A client with active (unarchived) matters cannot be archived; the row is
 * locked so a matter cannot be opened for it at the same moment. Clients are never deleted.
 */
export async function archiveClient(id: string): Promise<ClientDetail> {
  await db.$transaction(async (tx) => {
    const { archived } = await lockClient(tx, id);
    if (archived) return;
    const active = await tx.matter.count({ where: { clientId: id, archivedAt: null } });
    if (active > 0) {
      throw conflict(
        `This client has ${active} active matter${active === 1 ? "" : "s"}. Archive them before archiving the client.`,
      );
    }
    await tx.client.update({ where: { id }, data: { archivedAt: new Date() } });
  });
  return getClient(id);
}

export async function restoreClient(id: string): Promise<ClientDetail> {
  await db.$transaction(async (tx) => {
    await lockClient(tx, id);
    await tx.client.update({ where: { id }, data: { archivedAt: null } });
  });
  return getClient(id);
}

/** Active clients for pickers (matter creation). */
export async function listClientOptions() {
  return db.client.findMany({
    where: { archivedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}
