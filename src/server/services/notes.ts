import "server-only";
import type { NoteInput } from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { db } from "@/server/db";
import { ApiError, conflict, notFound } from "@/server/http";
import { assertId, lockMatter, recordActivity } from "./shared";

/** Internal notes are firm-only: they are served exclusively through authenticated admin routes. */
export type NoteItem = {
  id: string;
  body: string;
  author: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
  edited: boolean;
};

const select = {
  id: true,
  body: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true } },
} as const;

type Row = {
  id: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
  author: { id: string; name: string };
};

const toItem = (n: Row): NoteItem => ({
  id: n.id,
  body: n.body,
  author: n.author,
  createdAt: n.createdAt.toISOString(),
  updatedAt: n.updatedAt.toISOString(),
  // Prisma sets both timestamps on insert; a later change of more than a second is an edit.
  edited: n.updatedAt.getTime() - n.createdAt.getTime() > 1000,
});

export async function listNotes(matterId: string): Promise<NoteItem[]> {
  assertId(matterId, "Matter");
  const matter = await db.matter.findUnique({ where: { id: matterId }, select: { id: true } });
  if (!matter) throw notFound("Matter");
  const rows = await db.note.findMany({
    where: { matterId },
    orderBy: { createdAt: "desc" },
    select,
  });
  return rows.map(toItem);
}

export async function createNote(matterId: string, input: NoteInput, admin: AdminIdentity) {
  const note = await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, matterId);
    if (archived) throw conflict("This matter is archived. Restore it to add notes.");
    const created = await tx.note.create({
      data: { matterId, body: input.body, authorId: admin.id },
      select,
    });
    await recordActivity(tx, {
      matterId,
      type: "NOTE_ADDED",
      admin,
      metadata: { noteId: created.id },
    });
    await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    return created;
  });
  return toItem(note);
}

/** Only the note's author may edit it. */
export async function updateNote(
  matterId: string,
  noteId: string,
  input: NoteInput,
  admin: AdminIdentity,
) {
  assertId(noteId, "Note");
  const note = await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, matterId);
    const current = await tx.note.findFirst({ where: { id: noteId, matterId }, select });
    if (!current) throw notFound("Note");
    if (current.author.id !== admin.id) {
      throw new ApiError(403, "Only the author can edit this note.", "forbidden");
    }
    if (archived) throw conflict("This matter is archived. Restore it to edit notes.");
    if (current.body === input.body) return current;
    const updated = await tx.note.update({
      where: { id: noteId },
      data: { body: input.body },
      select,
    });
    await recordActivity(tx, { matterId, type: "NOTE_UPDATED", admin, metadata: { noteId } });
    return updated;
  });
  return toItem(note);
}
