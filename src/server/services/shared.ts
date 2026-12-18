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
  admin: AdminIdentity;
  taskId?: string;
  documentId?: string;
  metadata?: Prisma.InputJsonObject;
};

/** Appends an activity event in the caller's transaction, so it commits with the change itself. */
export async function recordActivity(tx: Tx, input: ActivityInput): Promise<void> {
  await tx.activityEvent.create({
    data: {
      matterId: input.matterId,
      type: input.type,
      actorType: "ADMIN",
      actorAdminId: input.admin.id,
      actorLabel: input.admin.name,
      taskId: input.taskId ?? null,
      documentId: input.documentId ?? null,
      metadata: input.metadata ?? {},
    },
  });
}

/** Locks a matter row for the rest of the transaction and returns its archive state. */
export async function lockMatter(tx: Tx, matterId: string): Promise<{ archived: boolean }> {
  assertId(matterId, "Matter");
  const rows = await tx.$queryRaw<{ archived_at: Date | null }[]>`
    SELECT archived_at FROM matters WHERE id = ${matterId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Matter");
  return { archived: rows[0].archived_at !== null };
}
