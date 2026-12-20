import "server-only";
import { appBaseUrl } from "@/server/app-url";
import { randomUUID } from "node:crypto";
import type { DocumentCategory } from "@/lib/domain";
import { formatDay } from "@/lib/format";
import type { DocumentRequestInput } from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { db } from "@/server/db";
import { encryptedLinkFor, enqueueEmail, sentRecently } from "@/server/email/outbox";
import { ApiError, conflict, notFound } from "@/server/http";
import { inspectPdf, PDF_MIME_TYPE, PdfRejectedError } from "@/server/pdf/inspect";
import { getStorage } from "@/server/storage";
import { sanitizeFileName, stagingKey, versionKey } from "@/server/storage/keys";
import {
  daysFromNow,
  findLink,
  issueLink,
  type LinkRow,
  linkState,
  revokeLiveLinks,
  UPLOAD_LINK_DAYS,
} from "./access-links";
import {
  maxUploadBytes,
  proveLease,
  removeQuietly,
  UPLOAD_WINDOW_MINUTES,
  type VersionItem,
} from "./documents";
import {
  ARCHIVED_MATTER,
  assertId,
  fromDay,
  LINK_CLOSED,
  lockMatter,
  recordActivity,
  toDay,
  type Tx,
} from "./shared";

/**
 * Client document requests (M4). The firm asks the client for a document; the client uploads a
 * PDF through a secure link (no account); the firm accepts it or asks for changes, which sends a
 * new link. Every submission becomes the next CLIENT_UPLOAD version of the request's document.
 * The state machine (REQUESTED → SUBMITTED → NEEDS_REVIEW → ACCEPTED / CHANGES_REQUESTED …) and
 * the link rules are enforced by PostgreSQL; this service performs the transitions.
 */

const VALIDATION_LEASE_SECONDS = 180;

export type RequestStatus =
  "REQUESTED" | "SUBMITTED" | "NEEDS_REVIEW" | "CHANGES_REQUESTED" | "ACCEPTED" | "CANCELLED";

export type RequestItem = {
  id: string;
  title: string;
  instructions: string | null;
  dueOn: string | null;
  status: RequestStatus;
  reviewNote: string | null;
  category: DocumentCategory;
  documentId: string | null;
  createdAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  acceptedAt: string | null;
  cancelledAt: string | null;
  /** The current link: its expiry and state (null once used up or never issued). */
  link: { expiresAt: string; state: "live" | "expired" } | null;
  /** Submitted versions, newest first. */
  submissions: VersionItem[];
};

const requestSelect = {
  id: true,
  matterId: true,
  title: true,
  instructions: true,
  dueOn: true,
  status: true,
  reviewNote: true,
  documentId: true,
  createdAt: true,
  submittedAt: true,
  reviewedAt: true,
  acceptedAt: true,
  cancelledAt: true,
  document: { select: { category: true } },
  accessTokens: {
    where: { purpose: "UPLOAD" as const, revokedAt: null, consumedAt: null },
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: { expiresAt: true },
  },
  versions: {
    orderBy: { versionNumber: "desc" as const },
    select: {
      id: true,
      versionNumber: true,
      fileName: true,
      sizeBytes: true,
      pageCount: true,
      sha256: true,
      kind: true,
      createdAt: true,
    },
  },
};

type RequestRow = {
  id: string;
  title: string;
  instructions: string | null;
  dueOn: Date | null;
  status: RequestStatus;
  reviewNote: string | null;
  documentId: string | null;
  createdAt: Date;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  acceptedAt: Date | null;
  cancelledAt: Date | null;
  document: { category: DocumentCategory } | null;
  accessTokens: { expiresAt: Date }[];
  versions: {
    id: string;
    versionNumber: number;
    fileName: string;
    sizeBytes: number;
    pageCount: number;
    sha256: string;
    kind: "ORIGINAL" | "CLIENT_UPLOAD" | "SIGNED";
    createdAt: Date;
  }[];
};

function toItem(r: RequestRow, clientName: string): RequestItem {
  const link = r.accessTokens[0];
  return {
    id: r.id,
    title: r.title,
    instructions: r.instructions,
    dueOn: r.dueOn ? toDay(r.dueOn) : null,
    status: r.status,
    reviewNote: r.reviewNote,
    category: r.document?.category ?? "OTHER",
    documentId: r.documentId,
    createdAt: r.createdAt.toISOString(),
    submittedAt: r.submittedAt?.toISOString() ?? null,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    acceptedAt: r.acceptedAt?.toISOString() ?? null,
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    link: link
      ? {
          expiresAt: link.expiresAt.toISOString(),
          state: link.expiresAt.getTime() > Date.now() ? "live" : "expired",
        }
      : null,
    submissions: r.versions.map((v) => ({
      ...v,
      uploadedBy: clientName,
      createdAt: v.createdAt.toISOString(),
    })),
  };
}

async function matterContext(matterId: string) {
  assertId(matterId, "Matter");
  const matter = await db.matter.findUnique({
    where: { id: matterId },
    select: {
      id: true,
      reference: true,
      archivedAt: true,
      client: { select: { name: true, contactName: true, email: true } },
    },
  });
  if (!matter) throw notFound("Matter");
  return matter;
}

export async function listRequests(matterId: string): Promise<RequestItem[]> {
  const matter = await matterContext(matterId);
  const rows = (await db.documentRequest.findMany({
    where: { matterId },
    orderBy: { createdAt: "desc" },
    select: requestSelect,
  })) as RequestRow[];
  return rows.map((r) => toItem(r, matter.client.contactName));
}

export async function getRequest(matterId: string, requestId: string): Promise<RequestItem> {
  const matter = await matterContext(matterId);
  assertId(requestId, "Request");
  const row = (await db.documentRequest.findFirst({
    where: { id: requestId, matterId },
    select: requestSelect,
  })) as RequestRow | null;
  if (!row) throw notFound("Request");
  return toItem(row, matter.client.contactName);
}

/** Locks a request of the matter for the rest of the transaction. */
async function lockRequest(tx: Tx, matterId: string, requestId: string) {
  assertId(requestId, "Request");
  // The matter first (same order as archiving): an archived matter is read-only, so no review,
  // cancellation, new link or reminder can be issued for it.
  const { archived } = await lockMatter(tx, matterId);
  if (archived) throw conflict(ARCHIVED_MATTER);
  const rows = await tx.$queryRaw<
    { status: RequestStatus; title: string; document_id: string | null }[]
  >`
    SELECT status, title, document_id FROM document_requests
     WHERE id = ${requestId}::uuid AND matter_id = ${matterId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Request");
  return rows[0];
}

const emailDue = (dueOn: Date | null) => (dueOn ? formatDay(toDay(dueOn)) : null);

// ───────── Admin actions ─────────

/**
 * Creates the request, its (still empty) document in the chosen category, the client's upload
 * link and the invitation email, in one transaction.
 */
export async function createRequest(
  matterId: string,
  input: DocumentRequestInput,
  admin: AdminIdentity,
): Promise<RequestItem> {
  const matter = await matterContext(matterId);
  const requestId = await db.$transaction(async (tx) => {
    const { archived } = await lockMatter(tx, matterId);
    if (archived) throw conflict("This matter is archived. Restore it to request documents.");
    const document = await tx.document.create({
      data: { matterId, title: input.title, category: input.category, origin: "CLIENT" },
      select: { id: true },
    });
    const dueOn = input.dueOn ? fromDay(input.dueOn) : null;
    const request = await tx.documentRequest.create({
      data: {
        matterId,
        title: input.title,
        instructions: input.instructions?.trim() || null,
        dueOn,
        documentId: document.id,
        requestedById: admin.id,
      },
      select: { id: true },
    });
    const expiresAt = daysFromNow(UPLOAD_LINK_DAYS);
    const link = await issueLink(
      tx,
      { purpose: "UPLOAD", documentRequestId: request.id },
      expiresAt,
    );
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_CREATED",
      admin,
      documentRequestId: request.id,
      metadata: { title: input.title },
    });
    await enqueueEmail(tx, {
      template: "DOCUMENT_REQUEST",
      to: matter.client.email,
      toName: matter.client.contactName,
      matterId,
      data: {
        recipientName: matter.client.contactName,
        title: input.title,
        instructions: input.instructions?.trim() || null,
        dueOn: emailDue(dueOn),
        expiresOn: formatDay(toDay(expiresAt)),
      },
      link: { tokenId: link.id, token: link.token, purpose: "UPLOAD" },
    });
    await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    return request.id;
  });
  return getRequest(matterId, requestId);
}

export async function acceptRequest(matterId: string, requestId: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const request = await lockRequest(tx, matterId, requestId);
    if (request.status !== "NEEDS_REVIEW")
      throw conflict("Only a submission awaiting review can be accepted.");
    await tx.documentRequest.update({
      where: { id: requestId },
      data: { status: "ACCEPTED", acceptedAt: new Date(), reviewedAt: new Date() },
    });
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_ACCEPTED",
      admin,
      documentRequestId: requestId,
      metadata: { title: request.title },
    });
  });
  return getRequest(matterId, requestId);
}

/** Asks for a corrected document: records the reason and sends the client a new link. */
export async function requestChanges(
  matterId: string,
  requestId: string,
  note: string,
  admin: AdminIdentity,
) {
  const matter = await matterContext(matterId);
  await db.$transaction(async (tx) => {
    const request = await lockRequest(tx, matterId, requestId);
    if (request.status !== "NEEDS_REVIEW") {
      throw conflict("Changes can only be requested for a submission awaiting review.");
    }
    await tx.documentRequest.update({
      where: { id: requestId },
      data: { status: "CHANGES_REQUESTED", reviewNote: note, reviewedAt: new Date() },
    });
    // The previous link was used by the submission; corrections get a fresh one.
    await revokeLiveLinks(tx, { purpose: "UPLOAD", documentRequestId: requestId });
    const expiresAt = daysFromNow(UPLOAD_LINK_DAYS);
    const link = await issueLink(
      tx,
      { purpose: "UPLOAD", documentRequestId: requestId },
      expiresAt,
    );
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_CHANGES_REQUESTED",
      admin,
      documentRequestId: requestId,
      metadata: { title: request.title, note },
    });
    await enqueueEmail(tx, {
      template: "CHANGES_REQUESTED",
      to: matter.client.email,
      toName: matter.client.contactName,
      matterId,
      data: {
        recipientName: matter.client.contactName,
        title: request.title,
        note,
        expiresOn: formatDay(toDay(expiresAt)),
      },
      link: { tokenId: link.id, token: link.token, purpose: "UPLOAD" },
    });
  });
  return getRequest(matterId, requestId);
}

export async function cancelRequest(matterId: string, requestId: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const request = await lockRequest(tx, matterId, requestId);
    if (request.status !== "REQUESTED" && request.status !== "CHANGES_REQUESTED") {
      throw conflict("Only an open request (not one under review) can be cancelled.");
    }
    await tx.documentRequest.update({
      where: { id: requestId },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    await revokeLiveLinks(tx, { purpose: "UPLOAD", documentRequestId: requestId });
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_CANCELLED",
      admin,
      documentRequestId: requestId,
      metadata: { title: request.title },
    });
  });
  return getRequest(matterId, requestId);
}

/** Replaces the client's link: the old one stops working immediately. */
export async function reissueRequestLink(
  matterId: string,
  requestId: string,
  admin: AdminIdentity,
) {
  const matter = await matterContext(matterId);
  await db.$transaction(async (tx) => {
    const request = await lockRequest(tx, matterId, requestId);
    if (request.status !== "REQUESTED" && request.status !== "CHANGES_REQUESTED") {
      throw conflict("A new link can only be sent while the request is open.");
    }
    await revokeLiveLinks(tx, { purpose: "UPLOAD", documentRequestId: requestId });
    const expiresAt = daysFromNow(UPLOAD_LINK_DAYS);
    const link = await issueLink(
      tx,
      { purpose: "UPLOAD", documentRequestId: requestId },
      expiresAt,
    );
    const full = await tx.documentRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { instructions: true, dueOn: true, reviewNote: true },
    });
    await recordActivity(tx, {
      matterId,
      type: "LINK_REISSUED",
      admin,
      documentRequestId: requestId,
      metadata: { title: request.title },
    });
    await enqueueEmail(tx, {
      template: request.status === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : "DOCUMENT_REQUEST",
      to: matter.client.email,
      toName: matter.client.contactName,
      matterId,
      data: {
        recipientName: matter.client.contactName,
        title: request.title,
        instructions: full.instructions,
        note: full.reviewNote,
        dueOn: emailDue(full.dueOn),
        expiresOn: formatDay(toDay(expiresAt)),
      },
      link: { tokenId: link.id, token: link.token, purpose: "UPLOAD" },
    });
  });
  return getRequest(matterId, requestId);
}

/** Re-sends the current link as a reminder (at most once a day). */
export async function remindRequest(matterId: string, requestId: string, admin: AdminIdentity) {
  const matter = await matterContext(matterId);
  await db.$transaction(async (tx) => {
    const request = await lockRequest(tx, matterId, requestId);
    if (request.status !== "REQUESTED" && request.status !== "CHANGES_REQUESTED") {
      throw conflict("Reminders can only be sent while the request is open.");
    }
    const live = await tx.accessToken.findFirst({
      where: {
        documentRequestId: requestId,
        purpose: "UPLOAD",
        revokedAt: null,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, expiresAt: true },
    });
    if (!live) throw conflict("The link has expired. Send a new link instead.");
    if (await sentRecently(tx, live.id, "DOCUMENT_REQUEST_REMINDER")) {
      throw conflict("A reminder was already sent in the last 24 hours.");
    }
    const encryptedLink = await encryptedLinkFor(tx, live.id);
    if (!encryptedLink) throw conflict("The link cannot be resent. Send a new link instead.");
    const full = await tx.documentRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { dueOn: true },
    });
    await enqueueEmail(tx, {
      template: "DOCUMENT_REQUEST_REMINDER",
      to: matter.client.email,
      toName: matter.client.contactName,
      matterId,
      data: {
        recipientName: matter.client.contactName,
        title: request.title,
        dueOn: emailDue(full.dueOn),
        expiresOn: formatDay(toDay(live.expiresAt)),
      },
      encryptedLink,
    });
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_REMINDER_SENT",
      admin,
      documentRequestId: requestId,
      metadata: { title: request.title },
    });
  });
  return getRequest(matterId, requestId);
}

// ───────── Client (public link) ─────────

export type ClientRequestView = {
  /** open: can upload · submitted: being reviewed · accepted · cancelled · expired · revoked ·
   *  replaced: this link was used and a newer one exists */
  state: "open" | "submitted" | "accepted" | "cancelled" | "expired" | "revoked" | "replaced";
  title: string;
  instructions: string | null;
  dueOn: string | null;
  reviewNote: string | null;
  firm: string;
  clientName: string;
  reference: string;
  expiresAt: string;
  submittedAt: string | null;
  maxBytes: number;
};

const INVALID_LINK = "This link is not valid. Please use the most recent link you received.";

async function loadLinkRequest(token: string) {
  const link = await findLink(token, "UPLOAD");
  if (!link?.documentRequestId) throw new ApiError(404, INVALID_LINK, "invalid_link");
  const request = await db.documentRequest.findUniqueOrThrow({
    where: { id: link.documentRequestId },
    select: {
      id: true,
      matterId: true,
      title: true,
      instructions: true,
      dueOn: true,
      status: true,
      reviewNote: true,
      submittedAt: true,
      documentId: true,
      requestedBy: { select: { email: true, name: true } },
      matter: {
        select: {
          reference: true,
          archivedAt: true,
          client: { select: { name: true, contactName: true } },
        },
      },
    },
  });
  return { link, request };
}

function viewState(
  link: LinkRow,
  status: RequestStatus,
  matterArchived: boolean,
): ClientRequestView["state"] {
  // An archived matter is read-only: its links show as no longer active, whatever their state.
  if (matterArchived) return "revoked";
  if (status === "CANCELLED") return "cancelled";
  if (status === "ACCEPTED") return "accepted";
  const state = linkState(link);
  if (state === "revoked") return "revoked";
  if (state === "used") return status === "CHANGES_REQUESTED" ? "replaced" : "submitted";
  if (state === "expired") return "expired";
  return status === "SUBMITTED" || status === "NEEDS_REVIEW" ? "submitted" : "open";
}

/** What the client sees for a link. Never includes internal notes or other matter data. */
export async function viewClientRequest(token: string): Promise<ClientRequestView> {
  const { link, request } = await loadLinkRequest(token);
  const state = viewState(link, request.status, request.matter.archivedAt !== null);
  return {
    state,
    title: request.title,
    instructions: request.instructions,
    dueOn: request.dueOn ? toDay(request.dueOn) : null,
    reviewNote:
      request.status === "CHANGES_REQUESTED" && state === "open" ? request.reviewNote : null,
    firm: "Vale & Hart LLP",
    clientName: request.matter.client.contactName,
    reference: request.matter.reference,
    expiresAt: link.expiresAt.toISOString(),
    submittedAt: request.submittedAt?.toISOString() ?? null,
    maxBytes: maxUploadBytes(),
  };
}

/**
 * Replaces an unfinished upload of this request (the client chose another file or retried): the
 * pending session is claimed and rejected in one transaction, which the database permits because
 * the request returns to its previous status within the same transaction.
 */
async function supersedePending(requestId: string, matterId: string, documentId: string) {
  const pending = await db.uploadSession.findMany({
    where: { documentRequestId: requestId, status: "PENDING" },
    select: { id: true, stagingKey: true, expiresAt: true },
  });
  for (const session of pending) {
    if (session.expiresAt.getTime() <= Date.now()) {
      await db.uploadSession.update({ where: { id: session.id }, data: { status: "EXPIRED" } });
    } else {
      const owner = randomUUID();
      await db.$transaction(async (tx) => {
        await proveLease(tx, owner);
        await tx.$executeRaw`
          UPDATE upload_sessions
             SET status = 'VALIDATING', lease_owner = ${owner}::uuid,
                 lease_expires_at = clock_timestamp() + interval '1 minute', claimed_at = now(),
                 final_storage_key = ${versionKey(matterId, documentId, randomUUID())}
           WHERE id = ${session.id}::uuid AND status = 'PENDING'`;
        await tx.$executeRaw`
          UPDATE document_requests SET submitted_from_status = status, status = 'SUBMITTED', submitted_at = now()
           WHERE id = ${requestId}::uuid AND status IN ('REQUESTED', 'CHANGES_REQUESTED')`;
        await tx.$executeRaw`
          UPDATE upload_sessions SET status = 'REJECTED', rejection_reason = 'Replaced by a new upload'
           WHERE id = ${session.id}::uuid AND status = 'VALIDATING'`;
        await tx.$executeRaw`
          UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL
           WHERE id = ${requestId}::uuid AND status = 'SUBMITTED'`;
      });
    }
    await removeQuietly([session.stagingKey]);
  }
}

/** Expires this request's lapsed uploads, returning a stuck submission to its previous state. */
async function expireLapsedClientUploads(requestId: string) {
  const lapsed = await db.uploadSession.findMany({
    where: {
      documentRequestId: requestId,
      OR: [
        { status: "PENDING", expiresAt: { lte: new Date() } },
        { status: "VALIDATING", leaseExpiresAt: { lte: new Date() } },
      ],
    },
    select: { id: true, status: true, stagingKey: true, finalStorageKey: true },
  });
  for (const session of lapsed) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE upload_sessions SET status = 'EXPIRED' WHERE id = ${session.id}::uuid`;
      if (session.status === "VALIDATING") {
        await tx.$executeRaw`
          UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL
           WHERE id = ${requestId}::uuid AND status = 'SUBMITTED'`;
      }
    });
    await removeQuietly([session.stagingKey, session.finalStorageKey]);
  }
}

export async function createClientUpload(
  token: string,
  input: { fileName: string; sizeBytes: number },
): Promise<{ uploadId: string; uploadUrl: string; expiresAt: string; maxBytes: number }> {
  const { link, request } = await loadLinkRequest(token);
  if (viewState(link, request.status, request.matter.archivedAt !== null) !== "open") {
    throw new ApiError(410, "This link can no longer be used to upload.", "link_closed");
  }
  const maxBytes = maxUploadBytes();
  if (input.sizeBytes > maxBytes) {
    throw new ApiError(422, `The file is larger than ${maxBytes / 1024 / 1024} MB.`, "too_large");
  }
  await expireLapsedClientUploads(request.id);
  await supersedePending(request.id, request.matterId, request.documentId!);

  const uploadId = randomUUID();
  const key = stagingKey(request.matterId, uploadId);
  const { url } = await getStorage().createUploadUrl(key);
  const expiresAt = new Date(Date.now() + UPLOAD_WINDOW_MINUTES * 60_000);
  await db.uploadSession.create({
    data: {
      id: uploadId,
      purpose: "CLIENT_REQUEST",
      stagingKey: key,
      declaredFileName: sanitizeFileName(input.fileName),
      declaredSizeBytes: input.sizeBytes,
      matterId: request.matterId,
      documentId: request.documentId,
      documentRequestId: request.id,
      accessTokenId: link.id,
      expiresAt,
    },
  });
  return { uploadId, uploadUrl: url, expiresAt: expiresAt.toISOString(), maxBytes };
}

/** Rejects a claimed client upload and returns the request to where it was (one transaction). */
async function rejectClientUpload(
  uploadId: string,
  requestId: string,
  matterId: string,
  leaseOwner: string,
  reason: string,
  clientLabel: string,
  title: string,
) {
  await db.$transaction(async (tx) => {
    await proveLease(tx, leaseOwner);
    await tx.$executeRaw`
      UPDATE upload_sessions SET status = 'REJECTED', rejection_reason = ${reason}
       WHERE id = ${uploadId}::uuid AND status = 'VALIDATING'`;
    await tx.$executeRaw`
      UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL
       WHERE id = ${requestId}::uuid AND status = 'SUBMITTED'`;
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_VALIDATION_FAILED",
      client: clientLabel,
      documentRequestId: requestId,
      metadata: { title, reason },
    });
  });
}

/**
 * Step 2 of a client upload: claims the session (the request becomes SUBMITTED), validates the
 * real bytes, stores them, and records the next CLIENT_UPLOAD version, NEEDS_REVIEW and the used
 * link in one transaction. A rejected file returns the request to its previous status.
 */
export async function finalizeClientUpload(
  token: string,
  uploadId: string,
): Promise<ClientRequestView> {
  assertId(uploadId, "Upload");
  const { link, request } = await loadLinkRequest(token);
  const session = await db.uploadSession.findFirst({
    where: { id: uploadId, accessTokenId: link.id, purpose: "CLIENT_REQUEST" },
    select: {
      status: true,
      stagingKey: true,
      declaredFileName: true,
      declaredSizeBytes: true,
      rejectionReason: true,
    },
  });
  if (!session) throw notFound("Upload");
  if (session.status === "FINALIZED") return viewClientRequest(token);
  if (session.status === "REJECTED") {
    throw new ApiError(422, session.rejectionReason ?? "The file was rejected.", "rejected");
  }
  if (session.status === "EXPIRED") {
    throw new ApiError(410, "This upload has expired. Please upload the file again.", "expired");
  }
  if (session.status === "VALIDATING") throw conflict("This upload is already being processed.");
  if (viewState(link, request.status, request.matter.archivedAt !== null) !== "open") {
    throw new ApiError(410, "This link can no longer be used to upload.", "link_closed");
  }

  const clientLabel = request.matter.client.contactName;
  const matterId = request.matterId;
  const documentId = request.documentId!;
  const leaseOwner = randomUUID();
  const versionId = randomUUID();
  const finalKey = versionKey(matterId, documentId, versionId);

  // 1. Claim: the session is VALIDATING and the request SUBMITTED, together.
  const claimed = await db.$transaction(async (tx) => {
    await proveLease(tx, leaseOwner);
    if ((await lockMatter(tx, matterId)).archived)
      throw new ApiError(410, LINK_CLOSED, "link_closed");
    const sessions = await tx.$executeRaw`
      UPDATE upload_sessions
         SET status = 'VALIDATING', lease_owner = ${leaseOwner}::uuid,
             lease_expires_at = clock_timestamp() + make_interval(secs => ${VALIDATION_LEASE_SECONDS}),
             claimed_at = now(), final_storage_key = ${finalKey}
       WHERE id = ${uploadId}::uuid AND status = 'PENDING' AND expires_at > clock_timestamp()`;
    if (sessions !== 1) return false;
    const requests = await tx.$executeRaw`
      UPDATE document_requests SET submitted_from_status = status, status = 'SUBMITTED', submitted_at = now()
       WHERE id = ${request.id}::uuid AND status IN ('REQUESTED', 'CHANGES_REQUESTED')`;
    if (requests !== 1) throw conflict("This request is no longer open for uploads.");
    await recordActivity(tx, {
      matterId,
      type: "REQUEST_SUBMITTED",
      client: clientLabel,
      documentRequestId: request.id,
      metadata: { title: request.title, fileName: session.declaredFileName },
    });
    return true;
  });
  if (!claimed) {
    await expireLapsedClientUploads(request.id);
    throw new ApiError(410, "This upload has expired. Please upload the file again.", "expired");
  }

  // 2. Validate the actual bytes.
  let bytes: Uint8Array | null = null;
  let inspected: { pageCount: number; sha256: string };
  try {
    bytes = await getStorage().read(session.stagingKey);
    if (!bytes) throw new PdfRejectedError("The file was not uploaded. Please try again.");
    if (bytes.length !== session.declaredSizeBytes) {
      throw new PdfRejectedError("The uploaded file does not match the selected file.");
    }
    inspected = await inspectPdf(bytes, maxUploadBytes());
  } catch (error) {
    const reason =
      error instanceof PdfRejectedError ? error.message : "The file could not be checked.";
    await rejectClientUpload(
      uploadId,
      request.id,
      matterId,
      leaseOwner,
      reason,
      clientLabel,
      request.title,
    );
    await removeQuietly([session.stagingKey]);
    if (error instanceof PdfRejectedError) throw new ApiError(422, reason, "rejected");
    throw error;
  }

  // 3. Store the validated bytes (never overwriting).
  try {
    await getStorage().write(finalKey, bytes);
  } catch (error) {
    await rejectClientUpload(
      uploadId,
      request.id,
      matterId,
      leaseOwner,
      "The file could not be stored.",
      clientLabel,
      request.title,
    ).catch(() => undefined);
    await removeQuietly([session.stagingKey]);
    throw error;
  }

  // 4. Record the submission.
  try {
    await db.$transaction(async (tx) => {
      await proveLease(tx, leaseOwner);
      // Re-checked under the matter lock: archiving may have happened while the file was checked.
      if ((await lockMatter(tx, matterId)).archived)
        throw new ApiError(410, LINK_CLOSED, "link_closed");
      await tx.$queryRaw`SELECT id FROM documents WHERE id = ${documentId}::uuid FOR UPDATE`;
      const [{ next }] = await tx.$queryRaw<{ next: number }[]>`
        SELECT (coalesce(max(version_number), 0) + 1)::int AS next
          FROM document_versions WHERE document_id = ${documentId}::uuid`;
      await tx.documentVersion.create({
        data: {
          id: versionId,
          matterId,
          documentId,
          versionNumber: next,
          kind: "CLIENT_UPLOAD",
          storageKey: finalKey,
          fileName: session.declaredFileName,
          mimeType: PDF_MIME_TYPE,
          sizeBytes: bytes.length,
          sha256: inspected.sha256,
          pageCount: inspected.pageCount,
          uploadedByType: "CLIENT",
          documentRequestId: request.id,
        },
      });
      await tx.$executeRaw`
        UPDATE upload_sessions
           SET status = 'FINALIZED', finalized_version_id = ${versionId}::uuid, finalized_at = now()
         WHERE id = ${uploadId}::uuid`;
      await tx.$executeRaw`
        UPDATE document_requests SET status = 'NEEDS_REVIEW', submitted_from_status = NULL
         WHERE id = ${request.id}::uuid`;
      await tx.accessToken.update({ where: { id: link.id }, data: { consumedAt: new Date() } });
      await recordActivity(tx, {
        matterId,
        type: "REQUEST_READY_FOR_REVIEW",
        client: clientLabel,
        documentRequestId: request.id,
        metadata: { title: request.title, versionNumber: next, fileName: session.declaredFileName },
        notify: {
          title: `${clientLabel} uploaded “${request.title}” (${request.matter.reference})`,
          href: `/matters/${matterId}`,
        },
      });
      await enqueueEmail(tx, {
        template: "ADMIN_UPLOAD_RECEIVED",
        to: request.requestedBy.email,
        toName: request.requestedBy.name,
        matterId,
        data: {
          recipientName: request.requestedBy.name,
          title: request.title,
          reference: request.matter.reference,
          signerName: clientLabel,
          appUrl: `${appBaseUrl()}/matters/${matterId}`,
        },
      });
      await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    await removeQuietly([finalKey, session.stagingKey]);
    await rejectClientUpload(
      uploadId,
      request.id,
      matterId,
      leaseOwner,
      "The document could not be saved.",
      clientLabel,
      request.title,
    ).catch(() => undefined);
    throw error;
  }

  await removeQuietly([session.stagingKey]);
  return viewClientRequest(token);
}
