import "server-only";
import { db } from "@/server/db";
import { documentSearchWhere } from "./document-index";

/** Global search for the top bar: a handful of matching matters, clients and documents. */
export async function search(q: string) {
  const contains = { contains: q, mode: "insensitive" as const };
  const [matters, clients, documents] = await Promise.all([
    db.matter.findMany({
      where: {
        archivedAt: null,
        OR: [{ reference: contains }, { title: contains }, { client: { name: contains } }],
      },
      orderBy: { updatedAt: "desc" },
      take: 6,
      select: { id: true, reference: true, title: true, client: { select: { name: true } } },
    }),
    db.client.findMany({
      where: {
        archivedAt: null,
        OR: [{ name: contains }, { contactName: contains }, { email: contains }],
      },
      orderBy: { name: "asc" },
      take: 4,
      select: { id: true, name: true, contactName: true },
    }),
    db.document.findMany({
      where: documentSearchWhere(q),
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, title: true, matter: { select: { id: true, reference: true } } },
    }),
  ]);
  return { matters, clients, documents };
}
