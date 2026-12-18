import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { DocumentCategory } from "@/lib/domain";
import type { DocumentIndexQuery } from "@/lib/validation";
import { db } from "@/server/db";

/**
 * Firm-wide document index: every document with at least one version, across active matters,
 * searchable on the server by title, file name, matter reference/title and client name.
 */
export type DocumentIndexItem = {
  id: string;
  title: string;
  category: DocumentCategory;
  origin: "FIRM" | "CLIENT";
  matter: { id: string; reference: string; title: string; clientName: string };
  current: {
    versionNumber: number;
    fileName: string;
    kind: "ORIGINAL" | "CLIENT_UPLOAD" | "SIGNED";
    createdAt: string;
  };
  versionCount: number;
};

export function documentSearchWhere(q: string): Prisma.DocumentWhereInput {
  const where: Prisma.DocumentWhereInput = {
    archivedAt: null,
    matter: { archivedAt: null },
    versions: { some: {} },
  };
  if (!q) return where;
  const contains = { contains: q, mode: "insensitive" as const };
  return {
    ...where,
    OR: [
      { title: contains },
      { versions: { some: { fileName: contains } } },
      { matter: { reference: contains } },
      { matter: { title: contains } },
      { matter: { client: { name: contains } } },
    ],
  };
}

export async function listDocumentIndex(query: DocumentIndexQuery) {
  const where: Prisma.DocumentWhereInput = {
    ...documentSearchWhere(query.q),
    ...(query.category && { category: query.category }),
    ...(query.origin && { origin: query.origin }),
  };
  const [rows, total] = await Promise.all([
    db.document.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        title: true,
        category: true,
        origin: true,
        _count: { select: { versions: true } },
        matter: {
          select: { id: true, reference: true, title: true, client: { select: { name: true } } },
        },
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { versionNumber: true, fileName: true, kind: true, createdAt: true },
        },
      },
    }),
    db.document.count({ where }),
  ]);
  const items: DocumentIndexItem[] = rows.map((d) => ({
    id: d.id,
    title: d.title,
    category: d.category,
    origin: d.origin,
    matter: {
      id: d.matter.id,
      reference: d.matter.reference,
      title: d.matter.title,
      clientName: d.matter.client.name,
    },
    current: { ...d.versions[0], createdAt: d.versions[0].createdAt.toISOString() },
    versionCount: d._count.versions,
  }));
  return { items, total, page: query.page, pageSize: query.pageSize };
}
