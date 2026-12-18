import "server-only";
import { db } from "@/server/db";

/** Global search for the top bar: a handful of matching matters and clients. */
export async function search(q: string) {
  const contains = { contains: q, mode: "insensitive" as const };
  const [matters, clients] = await Promise.all([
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
  ]);
  return { matters, clients };
}
