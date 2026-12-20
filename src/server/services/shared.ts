import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { uuidSchema } from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { notFound } from "@/server/http";

export type Tx = Prisma.TransactionClient;

/** "2026-12-22" for a DATE column value. */
export const toDay = (date: Date): string => date.toISOString().slice(0, 10);
/** DATE column value for "2026-12-22". */
export const fromDay = (day: string): Date => new Date(`${day}T00:00:00Z`);
/** "" (an empty optional form field) is stored as NULL. */
export const orNull = (value: string | undefined | null): string | null =>
  value === undefined || value === null || value.trim() === "" ? null : value.trim();

/** Rejects malformed ids as "not found" before they reach SQL. */
export function assertId(id: string, what: string): void {
  if (!uuidSchema.safeParse(id).success) throw notFound(what);
}

type ActivityInput = {
  matterId: string;
  type: Prisma.ActivityEventCreateManyInput["type"];
  /** The administrator who acted, or… */
  admin?: AdminIdentity;
  /** …the client (no account): recorded as a CLIENT actor with this label. */
  client?: string;
  taskId?: string;
  documentId?: string;
  documentRequestId?: string;
  signatureRequestId?: string;
  metadata?: Prisma.InputJsonObject;
  /** Also creates an in-app notification for the firm (same transaction). */
  notify?: { title: string; href: string };
};

/**
 * Appends an activity event in the caller's transaction, so it commits with the change itself,
 * and optionally the notification that points to it. Returns the event id.
 */
export async function recordActivity(tx: Tx, input: ActivityInput): Promise<string> {
  if (!input.admin && !input.client) throw new Error("An activity event needs an actor");
  const event = await tx.activityEvent.create({
    data: {
      matterId: input.matterId,
      type: input.type,
      actorType: input.admin ? "ADMIN" : "CLIENT",
      actorAdminId: input.admin?.id ?? null,
      actorLabel: input.admin?.name ?? input.client!,
      taskId: input.taskId ?? null,
      documentId: input.documentId ?? null,
      documentRequestId: input.documentRequestId ?? null,
      signatureRequestId: input.signatureRequestId ?? null,
      metadata: input.metadata ?? {},
    },
    select: { id: true },
  });
  if (input.notify) {
    await tx.notification.create({
      data: { activityEventId: event.id, title: input.notify.title, href: input.notify.href },
    });
  }
  return event.id;
}

export const ARCHIVED_MATTER = "This matter is archived. Restore it first.";

/** What a client link shows once its matter is archived (the same as any withdrawn link). */
export const LINK_CLOSED = "This link can no longer be used.";

/** Locks a matter row for the rest of the transaction and returns its archive state. */
export async function lockMatter(tx: Tx, matterId: string): Promise<{ archived: boolean }> {
  assertId(matterId, "Matter");
  const rows = await tx.$queryRaw<{ archived_at: Date | null }[]>`
    SELECT archived_at FROM matters WHERE id = ${matterId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Matter");
  return { archived: rows[0].archived_at !== null };
}
