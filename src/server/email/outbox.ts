import "server-only";
import { after } from "next/server";
import { db } from "@/server/db";
import { linkUrl } from "@/server/services/access-links";
import type { Tx } from "@/server/services/shared";
import { getStorage } from "@/server/storage";
import { decryptSecret, ENCRYPTION_KEY_VERSION, encryptSecret } from "./crypto";
import { type EmailProvider, resolveEmailProvider } from "./providers";
import { fillLink, renderEmail, type TemplateData, type TemplateName } from "./templates";

/**
 * Transactional email outbox. A business change and the email it causes are written in the same
 * transaction (the email cannot be lost or sent for a change that rolled back). Delivery happens
 * later: right after the response (best effort), from the admin "Send pending emails" action, or
 * from the protected cron route. Each row is claimed atomically (FOR UPDATE SKIP LOCKED), sent
 * with the outbox id as idempotency key, and retried with exponential backoff.
 */

export const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 60;

type Enqueue = {
  template: TemplateName;
  to: string;
  toName?: string | null;
  matterId?: string | null;
  data: TemplateData;
  /** The client link to insert at send time; its raw token is stored only encrypted. */
  link?: { tokenId: string; token: string; purpose: "SIGN" | "UPLOAD" };
  /** Reuse an already encrypted token (reminders resend the same live link). */
  encryptedLink?: {
    tokenId: string;
    ciphertext: Uint8Array;
    keyVersion: number;
    purpose: "SIGN" | "UPLOAD";
  };
  attachmentVersionId?: string;
};

export async function enqueueEmail(tx: Tx, email: Enqueue): Promise<string> {
  const rendered = renderEmail(email.template, email.data);
  const link = email.link
    ? {
        tokenId: email.link.tokenId,
        purpose: email.link.purpose,
        ciphertext: encryptSecret(email.link.token),
        keyVersion: ENCRYPTION_KEY_VERSION,
      }
    : email.encryptedLink;
  const row = await tx.emailOutbox.create({
    data: {
      matterId: email.matterId ?? null,
      template: email.template,
      toEmail: email.to,
      toName: email.toName ?? null,
      subject: rendered.subject,
      bodyHtml: rendered.html,
      bodyText: rendered.text,
      accessTokenId: link?.tokenId ?? null,
      accessTokenPurpose: link?.purpose ?? null,
      tokenCiphertext: link ? Buffer.from(link.ciphertext) : null,
      encryptionKeyVersion: link?.keyVersion ?? null,
      attachmentVersionId: email.attachmentVersionId ?? null,
    },
    select: { id: true },
  });
  return row.id;
}

/** Exponential backoff: 30 s, 1 min, 2 min, 4 min … capped at one hour. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));
}

type ClaimedRow = {
  id: string;
  to_email: string;
  to_name: string | null;
  subject: string;
  body_html: string;
  body_text: string;
  attempts: number;
  access_token_purpose: "SIGN" | "UPLOAD" | null;
  token_ciphertext: Uint8Array | null;
  token_live: boolean | null;
  attachment_key: string | null;
  attachment_name: string | null;
};

const safeError = (error: unknown) =>
  (error instanceof Error ? error.message : String(error))
    .replace(/[A-Za-z0-9_-]{43}/g, "[token]")
    .slice(0, 500);

/**
 * Sends due emails. Safe to run concurrently: rows are claimed with SKIP LOCKED and a lock that
 * expires, so a crashed sender's rows are picked up again (the idempotency key prevents a second
 * delivery). Emails whose link was revoked or used before sending are cancelled, not sent.
 */
export async function processOutbox(
  options: { limit?: number; provider?: EmailProvider } = {},
): Promise<{ sent: number; failed: number; retried: number; cancelled: number }> {
  const result = { sent: 0, failed: 0, retried: 0, cancelled: 0 };
  const provider = options.provider ?? resolveEmailProvider();
  const rows = await db.$queryRaw<ClaimedRow[]>`
    WITH due AS (
      SELECT id FROM email_outbox
       WHERE ((status = 'QUEUED' AND next_attempt_at <= now())
           OR (status = 'SENDING' AND locked_until < now()))
       ORDER BY created_at
       LIMIT ${options.limit ?? 20}
       FOR UPDATE SKIP LOCKED)
    UPDATE email_outbox o
       SET status = 'SENDING', attempts = o.attempts + 1,
           locked_until = now() + make_interval(secs => ${LOCK_SECONDS})
      FROM due
     WHERE o.id = due.id
    RETURNING o.id, o.to_email, o.to_name, o.subject, o.body_html, o.body_text, o.attempts,
      o.access_token_purpose, o.token_ciphertext,
      (SELECT t.revoked_at IS NULL AND t.consumed_at IS NULL AND t.expires_at > now()
         FROM access_tokens t WHERE t.id = o.access_token_id) AS token_live,
      (SELECT v.storage_key FROM document_versions v WHERE v.id = o.attachment_version_id) AS attachment_key,
      (SELECT v.file_name FROM document_versions v WHERE v.id = o.attachment_version_id) AS attachment_name`;

  for (const row of rows) {
    try {
      let html = row.body_html;
      let text = row.body_text;
      if (row.token_ciphertext) {
        if (row.token_live === false) {
          await db.emailOutbox.update({
            where: { id: row.id },
            data: {
              status: "CANCELLED",
              lockedUntil: null,
              lastError: "The link was revoked or used before sending",
            },
          });
          result.cancelled += 1;
          continue;
        }
        const token = decryptSecret(row.token_ciphertext);
        const url = linkUrl(row.access_token_purpose === "SIGN" ? "sign" : "upload", token);
        html = fillLink(html, url);
        text = fillLink(text, url);
      }
      const attachments = [];
      if (row.attachment_key) {
        const bytes = await getStorage().read(row.attachment_key);
        if (!bytes) throw new Error("The attachment is missing from storage");
        attachments.push({ filename: row.attachment_name ?? "document.pdf", content: bytes });
      }
      const { messageId } = await provider.send({
        id: row.id,
        to: row.to_email,
        toName: row.to_name,
        subject: row.subject,
        html,
        text,
        attachments,
      });
      await db.emailOutbox.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          providerMessageId: messageId,
          lockedUntil: null,
          lastError: null,
        },
      });
      result.sent += 1;
    } catch (error) {
      const final = row.attempts >= MAX_ATTEMPTS;
      await db.emailOutbox.update({
        where: { id: row.id },
        data: {
          status: final ? "FAILED" : "QUEUED",
          lockedUntil: null,
          lastError: safeError(error),
          nextAttemptAt: new Date(Date.now() + retryDelaySeconds(row.attempts) * 1000),
        },
      });
      if (final) result.failed += 1;
      else result.retried += 1;
    }
  }
  return result;
}

/**
 * Schedules delivery right after the current response (best effort; the outbox keeps anything
 * not sent). Disabled with EMAIL_DELIVERY=manual (tests drive processOutbox themselves).
 */
export function deliverSoon(): void {
  if (process.env.EMAIL_DELIVERY === "manual") return;
  const run = () =>
    processOutbox().catch((error) => console.error("Email delivery failed:", safeError(error)));
  try {
    after(run);
  } catch {
    void run();
  }
}

/**
 * The encrypted link of the most recent email sent for a token, so a reminder can resend the
 * same live link without the raw token ever being stored.
 */
export async function encryptedLinkFor(tx: Tx, tokenId: string) {
  const row = await tx.emailOutbox.findFirst({
    where: { accessTokenId: tokenId, tokenCiphertext: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { tokenCiphertext: true, encryptionKeyVersion: true, accessTokenPurpose: true },
  });
  if (!row?.tokenCiphertext || !row.encryptionKeyVersion || !row.accessTokenPurpose) return null;
  if (row.accessTokenPurpose === "SIGNED_COPY_DOWNLOAD") return null;
  return {
    tokenId,
    ciphertext: row.tokenCiphertext,
    keyVersion: row.encryptionKeyVersion,
    purpose: row.accessTokenPurpose,
  };
}

/** True when an email of this template was queued for the target within the last `hours`. */
export async function sentRecently(tx: Tx, tokenId: string, template: TemplateName, hours = 24) {
  const recent = await tx.emailOutbox.findFirst({
    where: {
      accessTokenId: tokenId,
      template,
      createdAt: { gt: new Date(Date.now() - hours * 3_600_000) },
    },
    select: { id: true },
  });
  return recent !== null;
}

// ───────── Demo email log ─────────

export const demoMode = () => process.env.DEMO_MODE === "true";

export type EmailLogItem = {
  id: string;
  template: string;
  to: string;
  toName: string | null;
  subject: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  text: string;
  link: string | null;
  /** How a SENT email left Docket: handed to a real provider, or only written to the server log. */
  delivery: "provider" | "logged" | null;
};

/** The console provider's message ids start with "console-": such emails never reach an inbox. */
export const deliveryOf = (status: string, providerMessageId: string | null) =>
  status !== "SENT" ? null : providerMessageId?.startsWith("console-") ? "logged" : "provider";

/** Which provider the server is configured with right now (no secrets), for the email log. */
export function emailDeliveryMode(): "resend" | "smtp" | "console" | "misconfigured" {
  try {
    return resolveEmailProvider().name;
  } catch {
    return "misconfigured";
  }
}

/**
 * Recent emails as the recipient sees them, including the working link — only for an
 * authenticated admin, and only when DEMO_MODE=true (reviewers without access to the inboxes).
 */
export async function listEmailLog(limit = 50): Promise<EmailLogItem[]> {
  const rows = await db.emailOutbox.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      template: true,
      toEmail: true,
      toName: true,
      subject: true,
      status: true,
      attempts: true,
      lastError: true,
      createdAt: true,
      sentAt: true,
      bodyText: true,
      tokenCiphertext: true,
      accessTokenPurpose: true,
      providerMessageId: true,
    },
  });
  return rows.map((row) => {
    let link: string | null = null;
    if (row.tokenCiphertext) {
      try {
        link = linkUrl(
          row.accessTokenPurpose === "SIGN" ? "sign" : "upload",
          decryptSecret(row.tokenCiphertext),
        );
      } catch {
        link = null; // encrypted with another key (e.g. before a restart without APP_ENCRYPTION_KEY)
      }
    }
    return {
      id: row.id,
      template: row.template,
      to: row.toEmail,
      toName: row.toName,
      subject: row.subject,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null,
      text: link ? fillLink(row.bodyText, link) : row.bodyText,
      link,
      delivery: deliveryOf(row.status, row.providerMessageId),
    };
  });
}

export async function outboxSummary() {
  const groups = await db.emailOutbox.groupBy({ by: ["status"], _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.status, g._count._all])) as Record<string, number>;
}
