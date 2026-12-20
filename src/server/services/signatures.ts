import "server-only";
import { appBaseUrl } from "@/server/app-url";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import type { Prisma } from "@/generated/prisma/client";
import { formatDay } from "@/lib/format";
import { CONSENT_TEXT, type SignatureField, type SignatureInput } from "@/lib/signing";
import type { AuthContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { encryptedLinkFor, enqueueEmail, sentRecently } from "@/server/email/outbox";
import { ApiError, conflict, notFound } from "@/server/http";
import { PdfRejectedError, sha256Hex } from "@/server/pdf/inspect";
import { assertFieldFits, stampSignature, validateSignaturePng } from "@/server/pdf/signature";
import { getStorage } from "@/server/storage";
import { versionKey } from "@/server/storage/keys";
import {
  daysFromNow,
  findLink,
  issueLink,
  type LinkRow,
  linkState,
  revokeLiveLinks,
  SIGN_LINK_DAYS,
} from "./access-links";
import { READ_URL_SECONDS, removeQuietly } from "./documents";
import {
  ARCHIVED_MATTER,
  assertId,
  LINK_CLOSED,
  lockMatter,
  recordActivity,
  toDay,
  type Tx,
} from "./shared";

/**
 * Electronic signatures (M5). One signer per PDF version. A client signs through a secure link:
 * SENT → VIEWED (opened) → STARTED (signing sheet opened) → SIGNED; an administrator signs
 * directly. Signing takes a short claim on the request (so two attempts cannot both sign),
 * stamps the signature into a new PDF, stores it under a new key and then, in one transaction,
 * records the SIGNED version (parent = the original) and the request's evidence. PostgreSQL
 * re-checks the claim, the link, the hashes and the version provenance at COMMIT.
 */

const CLAIM_SECONDS = 90;
const APP_URL = appBaseUrl;

export type SignatureStatus = "SENT" | "VIEWED" | "STARTED" | "SIGNED" | "REVOKED";

export type SignatureItem = {
  id: string;
  status: SignatureStatus;
  /** SENT/VIEWED/STARTED past the link expiry. */
  expired: boolean;
  signerType: "CLIENT" | "ADMIN";
  signerName: string;
  signerEmail: string | null;
  message: string | null;
  document: { id: string; title: string };
  version: { id: string; versionNumber: number; fileName: string };
  field: SignatureField;
  expiresAt: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  startedAt: string | null;
  signedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  signedVersion: { id: string; versionNumber: number; fileName: string } | null;
  evidence: {
    method: "TYPED" | "DRAWN";
    fullName: string;
    consentText: string;
    consentAt: string;
    ip: string;
    userAgent: string;
    sourceSha256: string;
    signatureImageSha256: string;
    signedSha256: string;
  } | null;
};

const select = {
  id: true,
  status: true,
  signerType: true,
  signerName: true,
  signerEmail: true,
  message: true,
  fieldPage: true,
  fieldX: true,
  fieldY: true,
  fieldWidth: true,
  fieldHeight: true,
  expiresAt: true,
  sentAt: true,
  viewedAt: true,
  startedAt: true,
  signedAt: true,
  revokedAt: true,
  createdAt: true,
  sourceSha256: true,
  signatureMethod: true,
  signerFullName: true,
  consentText: true,
  consentAt: true,
  signerIp: true,
  signerUserAgent: true,
  signatureImageSha256: true,
  signedSha256: true,
  document: { select: { id: true, title: true } },
  version: { select: { id: true, versionNumber: true, fileName: true } },
  signedVersion: { select: { id: true, versionNumber: true, fileName: true } },
} as const;

type Row = {
  id: string;
  status: SignatureStatus;
  signerType: "CLIENT" | "ADMIN";
  signerName: string;
  signerEmail: string | null;
  message: string | null;
  fieldPage: number;
  fieldX: number;
  fieldY: number;
  fieldWidth: number;
  fieldHeight: number;
  expiresAt: Date | null;
  sentAt: Date | null;
  viewedAt: Date | null;
  startedAt: Date | null;
  signedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  sourceSha256: string;
  signatureMethod: "TYPED" | "DRAWN" | null;
  signerFullName: string | null;
  consentText: string | null;
  consentAt: Date | null;
  signerIp: string | null;
  signerUserAgent: string | null;
  signatureImageSha256: string | null;
  signedSha256: string | null;
  document: { id: string; title: string };
  version: { id: string; versionNumber: number; fileName: string };
  signedVersion: { id: string; versionNumber: number; fileName: string } | null;
};

const iso = (d: Date | null) => d?.toISOString() ?? null;
const OPEN: SignatureStatus[] = ["SENT", "VIEWED", "STARTED"];

function toItem(r: Row): SignatureItem {
  return {
    id: r.id,
    status: r.status,
    expired: OPEN.includes(r.status) && r.expiresAt !== null && r.expiresAt.getTime() <= Date.now(),
    signerType: r.signerType,
    signerName: r.signerName,
    signerEmail: r.signerEmail,
    message: r.message,
    document: r.document,
    version: r.version,
    field: {
      page: r.fieldPage,
      x: r.fieldX,
      y: r.fieldY,
      width: r.fieldWidth,
      height: r.fieldHeight,
    },
    expiresAt: iso(r.expiresAt),
    sentAt: iso(r.sentAt),
    viewedAt: iso(r.viewedAt),
    startedAt: iso(r.startedAt),
    signedAt: iso(r.signedAt),
    revokedAt: iso(r.revokedAt),
    createdAt: r.createdAt.toISOString(),
    signedVersion: r.signedVersion,
    evidence:
      r.status === "SIGNED" && r.signatureMethod
        ? {
            method: r.signatureMethod,
            fullName: r.signerFullName!,
            consentText: r.consentText!,
            consentAt: r.consentAt!.toISOString(),
            ip: r.signerIp!,
            userAgent: r.signerUserAgent!,
            sourceSha256: r.sourceSha256,
            signatureImageSha256: r.signatureImageSha256!,
            signedSha256: r.signedSha256!,
          }
        : null,
  };
}

export async function listSignatures(matterId: string): Promise<SignatureItem[]> {
  assertId(matterId, "Matter");
  const matter = await db.matter.findUnique({ where: { id: matterId }, select: { id: true } });
  if (!matter) throw notFound("Matter");
  const rows = (await db.signatureRequest.findMany({
    where: { matterId },
    orderBy: { createdAt: "desc" },
    select,
  })) as Row[];
  return rows.map(toItem);
}

async function getSignature(matterId: string, id: string): Promise<SignatureItem> {
  const row = (await db.signatureRequest.findFirst({
    where: { id, matterId },
    select,
  })) as Row | null;
  if (!row) throw notFound("Signature request");
  return toItem(row);
}

/** Transaction-local proof of the signing claim (checked by the signature_requests triggers). */
const proveClaim = (tx: Tx, claimId: string) =>
  tx.$queryRaw`SELECT set_config('docket.signing_claim_id', ${claimId}, true)`;

const isUniqueViolation = (error: unknown) => {
  const e = error as { code?: string; message?: string };
  return e?.code === "P2002" || /23505|unique constraint|one_signer/i.test(e?.message ?? "");
};

/** The version to sign: must belong to the document and matter, and not be a signed copy. */
async function loadSource(matterId: string, documentId: string, versionId: string) {
  assertId(matterId, "Matter");
  assertId(documentId, "Document");
  assertId(versionId, "Version");
  const version = await db.documentVersion.findFirst({
    where: { id: versionId, documentId, matterId },
    select: {
      id: true,
      kind: true,
      sha256: true,
      storageKey: true,
      fileName: true,
      versionNumber: true,
      document: {
        select: {
          title: true,
          archivedAt: true,
          matter: {
            select: {
              reference: true,
              archivedAt: true,
              clientId: true,
              client: { select: { contactName: true, email: true, archivedAt: true } },
            },
          },
        },
      },
    },
  });
  if (!version) throw notFound("Version");
  if (version.kind === "SIGNED") throw conflict("A signed copy cannot be signed again.");
  if (version.document.matter.archivedAt) throw conflict("This matter is archived.");
  if (version.document.archivedAt) throw conflict("This document is archived.");
  return version;
}

async function readVerified(storageKey: string, sha256: string): Promise<Uint8Array> {
  const bytes = await getStorage().read(storageKey);
  if (!bytes) throw new ApiError(500, "The document file is missing from storage.", "storage");
  if (sha256Hex(bytes) !== sha256) {
    throw new ApiError(500, "The stored document does not match its recorded hash.", "integrity");
  }
  return bytes;
}

const asUserError = (error: unknown) =>
  error instanceof PdfRejectedError ? new ApiError(422, error.message, "invalid") : error;

// ───────── Admin: request a client signature ─────────

export async function createSignatureRequest(
  matterId: string,
  input: { documentId: string; versionId: string; field: SignatureField; message?: string },
  auth: AuthContext,
): Promise<SignatureItem> {
  const source = await loadSource(matterId, input.documentId, input.versionId);
  if (source.document.matter.client.archivedAt) throw conflict("This client is archived.");
  try {
    await assertFieldFits(await readVerified(source.storageKey, source.sha256), input.field);
  } catch (error) {
    throw asUserError(error);
  }
  const client = source.document.matter.client;
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const { archived } = await lockMatter(tx, matterId);
      if (archived) throw conflict("This matter is archived.");
      const expiresAt = daysFromNow(SIGN_LINK_DAYS);
      const request = await tx.signatureRequest.create({
        data: {
          matterId,
          documentId: input.documentId,
          documentVersionId: input.versionId,
          sourceSha256: source.sha256,
          signerType: "CLIENT",
          signerName: client.contactName,
          signerEmail: client.email,
          clientId: source.document.matter.clientId,
          requestedById: auth.admin.id,
          status: "SENT",
          message: input.message?.trim() || null,
          fieldPage: input.field.page,
          fieldX: input.field.x,
          fieldY: input.field.y,
          fieldWidth: input.field.width,
          fieldHeight: input.field.height,
          expiresAt,
          sentAt: new Date(),
        },
        select: { id: true },
      });
      const link = await issueLink(
        tx,
        { purpose: "SIGN", signatureRequestId: request.id },
        expiresAt,
      );
      await recordActivity(tx, {
        matterId,
        type: "SIGNATURE_SENT",
        admin: auth.admin,
        signatureRequestId: request.id,
        metadata: {
          title: source.document.title,
          versionNumber: source.versionNumber,
          signer: client.contactName,
        },
      });
      await enqueueEmail(tx, {
        template: "SIGNATURE_INVITATION",
        to: client.email,
        toName: client.contactName,
        matterId,
        data: {
          recipientName: client.contactName,
          title: `${source.document.title} (version ${source.versionNumber})`,
          instructions: input.message?.trim() || null,
          expiresOn: formatDay(toDay(expiresAt)),
        },
        link: { tokenId: link.id, token: link.token, purpose: "SIGN" },
      });
      await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
      return request.id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict(
        "This version already has a signature request. Revoke it first, or upload a new version.",
      );
    }
    throw error;
  }
  return getSignature(matterId, id);
}

async function lockSignature(tx: Tx, matterId: string, id: string) {
  assertId(id, "Signature request");
  // The matter first (same order as archiving): an archived matter is read-only, so no new link,
  // reminder or revocation can be issued for it (archiving already revoked its links).
  const { archived } = await lockMatter(tx, matterId);
  if (archived) throw conflict(ARCHIVED_MATTER);
  const rows = await tx.$queryRaw<
    { status: SignatureStatus; expires_at: Date | null; signer_type: string }[]
  >`
    SELECT status, expires_at, signer_type FROM signature_requests
     WHERE id = ${id}::uuid AND matter_id = ${matterId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Signature request");
  return rows[0];
}

export async function revokeSignature(matterId: string, id: string, auth: AuthContext) {
  await db.$transaction(async (tx) => {
    const current = await lockSignature(tx, matterId, id);
    if (!OPEN.includes(current.status)) throw conflict("Only an unsigned request can be revoked.");
    await tx.signatureRequest.update({
      where: { id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await revokeLiveLinks(tx, { purpose: "SIGN", signatureRequestId: id });
    const info = await tx.signatureRequest.findUniqueOrThrow({
      where: { id },
      select: { document: { select: { title: true } } },
    });
    await recordActivity(tx, {
      matterId,
      type: "SIGNATURE_REVOKED",
      admin: auth.admin,
      signatureRequestId: id,
      metadata: { title: info.document.title },
    });
  });
  return getSignature(matterId, id);
}

/** Sends a new link (the old one stops working) and extends the expiry. */
export async function resendSignature(matterId: string, id: string, auth: AuthContext) {
  await db.$transaction(async (tx) => {
    const current = await lockSignature(tx, matterId, id);
    if (!OPEN.includes(current.status) || current.signer_type !== "CLIENT") {
      throw conflict("Only an unsigned client request can be resent.");
    }
    await revokeLiveLinks(tx, { purpose: "SIGN", signatureRequestId: id });
    const proposed = daysFromNow(SIGN_LINK_DAYS);
    const expiresAt =
      current.expires_at && current.expires_at > proposed ? current.expires_at : proposed;
    await tx.signatureRequest.update({ where: { id }, data: { expiresAt } });
    const link = await issueLink(tx, { purpose: "SIGN", signatureRequestId: id }, expiresAt);
    const info = await tx.signatureRequest.findUniqueOrThrow({
      where: { id },
      select: {
        signerName: true,
        signerEmail: true,
        message: true,
        document: { select: { title: true } },
        version: { select: { versionNumber: true } },
      },
    });
    await recordActivity(tx, {
      matterId,
      type: "LINK_REISSUED",
      admin: auth.admin,
      signatureRequestId: id,
      metadata: { title: info.document.title },
    });
    await enqueueEmail(tx, {
      template: "SIGNATURE_INVITATION",
      to: info.signerEmail!,
      toName: info.signerName,
      matterId,
      data: {
        recipientName: info.signerName,
        title: `${info.document.title} (version ${info.version.versionNumber})`,
        instructions: info.message,
        expiresOn: formatDay(toDay(expiresAt)),
      },
      link: { tokenId: link.id, token: link.token, purpose: "SIGN" },
    });
  });
  return getSignature(matterId, id);
}

/** Re-sends the current link as a reminder (at most once a day). */
export async function remindSignature(matterId: string, id: string, auth: AuthContext) {
  await db.$transaction(async (tx) => {
    const current = await lockSignature(tx, matterId, id);
    if (!OPEN.includes(current.status) || current.signer_type !== "CLIENT") {
      throw conflict("Reminders are only for unsigned client requests.");
    }
    const live = await tx.accessToken.findFirst({
      where: {
        signatureRequestId: id,
        purpose: "SIGN",
        revokedAt: null,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, expiresAt: true },
    });
    if (!live) throw conflict("The signing link has expired. Resend the request instead.");
    if (await sentRecently(tx, live.id, "SIGNATURE_REMINDER")) {
      throw conflict("A reminder was already sent in the last 24 hours.");
    }
    const encryptedLink = await encryptedLinkFor(tx, live.id);
    if (!encryptedLink) throw conflict("The link cannot be resent. Resend the request instead.");
    const info = await tx.signatureRequest.findUniqueOrThrow({
      where: { id },
      select: {
        signerName: true,
        signerEmail: true,
        document: { select: { title: true } },
        version: { select: { versionNumber: true } },
      },
    });
    await enqueueEmail(tx, {
      template: "SIGNATURE_REMINDER",
      to: info.signerEmail!,
      toName: info.signerName,
      matterId,
      data: {
        recipientName: info.signerName,
        title: `${info.document.title} (version ${info.version.versionNumber})`,
        expiresOn: formatDay(toDay(live.expiresAt)),
      },
      encryptedLink,
    });
    await recordActivity(tx, {
      matterId,
      type: "SIGNATURE_REMINDER_SENT",
      admin: auth.admin,
      signatureRequestId: id,
      metadata: { title: info.document.title },
    });
  });
  return getSignature(matterId, id);
}

// ───────── Shared signing pipeline ─────────

type Signer = {
  fullName: string;
  method: "TYPED" | "DRAWN";
  png: Uint8Array;
  ip: string;
  userAgent: string;
};

/** The database clock (the same clock the triggers compare timestamps against). */
async function dbNow(): Promise<Date> {
  const [{ now }] = await db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return now;
}

/** Stamps and stores the signed PDF; returns what the transaction needs to record it. */
async function produceSignedPdf(
  source: {
    storageKey: string;
    sha256: string;
    fileName: string;
    versionNumber: number;
    title: string;
    reference: string;
  },
  matterId: string,
  documentId: string,
  field: SignatureField,
  signer: Signer & {
    role: "Client" | "Administrator";
    email: string | null;
    requestId: string;
    signedAt: Date;
  },
) {
  const sourceBytes = await readVerified(source.storageKey, source.sha256);
  const imageSha256 = sha256Hex(signer.png);
  let signed: Uint8Array;
  try {
    signed = await stampSignature(sourceBytes, field, signer.png, {
      documentTitle: source.title,
      fileName: source.fileName,
      versionNumber: source.versionNumber,
      matterReference: source.reference,
      signerName: signer.fullName,
      signerRole: signer.role,
      signerEmail: signer.email,
      method: signer.method,
      signedAt: signer.signedAt,
      ip: signer.ip,
      userAgent: signer.userAgent,
      consentText: CONSENT_TEXT,
      sourceSha256: source.sha256,
      signatureImageSha256: imageSha256,
      requestId: signer.requestId,
    });
  } catch (error) {
    throw asUserError(error);
  }
  const versionId = randomUUID();
  const key = versionKey(matterId, documentId, versionId);
  await getStorage().write(key, signed);
  return {
    versionId,
    key,
    bytes: signed,
    sha256: sha256Hex(signed),
    imageSha256,
    fileName: source.fileName.replace(/\.pdf$/i, "") + " (signed).pdf",
  };
}

/** Inserts the SIGNED version (next number, parent = source) inside the caller's transaction. */
async function insertSignedVersion(
  tx: Tx,
  matterId: string,
  documentId: string,
  sourceVersionId: string,
  out: { versionId: string; key: string; bytes: Uint8Array; sha256: string; fileName: string },
) {
  await tx.$queryRaw`SELECT id FROM documents WHERE id = ${documentId}::uuid FOR UPDATE`;
  const [{ next }] = await tx.$queryRaw<{ next: number }[]>`
    SELECT (coalesce(max(version_number), 0) + 1)::int AS next FROM document_versions WHERE document_id = ${documentId}::uuid`;
  const pageCount = (await PDFDocument.load(out.bytes, { updateMetadata: false })).getPageCount();
  await tx.documentVersion.create({
    data: {
      id: out.versionId,
      matterId,
      documentId,
      versionNumber: next,
      kind: "SIGNED",
      storageKey: out.key,
      fileName: out.fileName,
      mimeType: "application/pdf",
      sizeBytes: out.bytes.length,
      sha256: out.sha256,
      pageCount,
      uploadedByType: "SYSTEM",
      parentVersionId: sourceVersionId,
    },
  });
  return next;
}

// ───────── Admin signs ─────────

export async function adminSign(
  matterId: string,
  input: {
    documentId: string;
    versionId: string;
    field: SignatureField;
    signature: SignatureInput;
  },
  auth: AuthContext,
  meta: { ip: string | null; userAgent: string | null },
): Promise<SignatureItem> {
  const source = await loadSource(matterId, input.documentId, input.versionId);
  let png: Uint8Array;
  try {
    png = validateSignaturePng(input.signature.image);
  } catch (error) {
    throw asUserError(error);
  }
  const existing = await db.signatureRequest.findFirst({
    where: {
      documentVersionId: input.versionId,
      status: { in: ["SENT", "VIEWED", "STARTED", "SIGNED"] },
    },
    select: { id: true },
  });
  if (existing) throw conflict("This version already has a signature request.");

  const requestId = randomUUID();
  const claimId = randomUUID();
  const signedAt = await dbNow();
  const out = await produceSignedPdf(
    { ...source, title: source.document.title, reference: source.document.matter.reference },
    matterId,
    input.documentId,
    input.field,
    {
      fullName: input.signature.fullName,
      method: input.signature.method,
      png,
      ip: meta.ip ?? "0.0.0.0",
      userAgent: (meta.userAgent ?? "unknown").slice(0, 500),
      role: "Administrator",
      email: auth.admin.email,
      requestId,
      signedAt,
    },
  );
  try {
    await db.$transaction(async (tx) => {
      await proveClaim(tx, claimId);
      const { archived } = await lockMatter(tx, matterId);
      if (archived) throw conflict("This matter is archived.");
      const versionNumber = await insertSignedVersion(
        tx,
        matterId,
        input.documentId,
        input.versionId,
        out,
      );
      await tx.$executeRaw`
        INSERT INTO signature_requests (
          id, matter_id, document_id, document_version_id, source_sha256, signer_type, signer_name, signer_email,
          signer_admin_id, admin_session_id, requested_by_id, status, field_page, field_x, field_y, field_width,
          field_height, signing_claim_id, signing_claim_expires_at, signature_method, signer_full_name,
          consent_text, consent_at, signature_image_sha256, signed_sha256, signer_ip, signer_user_agent,
          signed_at, signed_version_id, updated_at)
        VALUES (
          ${requestId}::uuid, ${matterId}::uuid, ${input.documentId}::uuid, ${input.versionId}::uuid, ${source.sha256},
          'ADMIN', ${auth.admin.name}, ${auth.admin.email}, ${auth.admin.id}::uuid, ${auth.sessionId}::uuid,
          ${auth.admin.id}::uuid, 'SIGNED', ${input.field.page}, ${input.field.x}, ${input.field.y},
          ${input.field.width}, ${input.field.height}, ${claimId}::uuid,
          clock_timestamp() + make_interval(secs => ${CLAIM_SECONDS}),
          ${input.signature.method}::signature_method, ${input.signature.fullName}, ${CONSENT_TEXT}, ${signedAt},
          ${out.imageSha256}, ${out.sha256}, ${meta.ip ?? "0.0.0.0"}::inet, ${(meta.userAgent ?? "unknown").slice(0, 500)},
          ${signedAt}, ${out.versionId}::uuid, now())`;
      await recordActivity(tx, {
        matterId,
        type: "SIGNATURE_SIGNED",
        admin: auth.admin,
        signatureRequestId: requestId,
        metadata: { title: source.document.title, versionNumber, signer: input.signature.fullName },
      });
      await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    await removeQuietly([out.key]);
    if (isUniqueViolation(error)) throw conflict("This version already has a signature request.");
    throw error;
  }
  return getSignature(matterId, requestId);
}

// ───────── Client (public link) ─────────

export type ClientSigningView = {
  state: "open" | "signed" | "expired" | "revoked";
  status: SignatureStatus;
  title: string;
  fileName: string;
  versionNumber: number;
  pageCount: number;
  field: SignatureField;
  signerName: string;
  message: string | null;
  firm: string;
  reference: string;
  expiresAt: string | null;
  signedAt: string | null;
  consentText: string;
};

const INVALID_LINK = "This link is not valid. Please use the most recent link you received.";

const signingSelect = {
  id: true,
  matterId: true,
  documentId: true,
  status: true,
  signerName: true,
  signerEmail: true,
  message: true,
  expiresAt: true,
  signedAt: true,
  sourceSha256: true,
  requestedBy: { select: { email: true, name: true } },
  fieldPage: true,
  fieldX: true,
  fieldY: true,
  fieldWidth: true,
  fieldHeight: true,
  document: {
    select: { title: true, matter: { select: { reference: true, archivedAt: true } } },
  },
  version: {
    select: {
      id: true,
      versionNumber: true,
      fileName: true,
      pageCount: true,
      storageKey: true,
      sha256: true,
    },
  },
  signedVersion: { select: { storageKey: true, fileName: true } },
} satisfies Prisma.SignatureRequestSelect;

type SigningRow = Prisma.SignatureRequestGetPayload<{ select: typeof signingSelect }>;

async function loadSigning(token: string): Promise<{ link: LinkRow; request: SigningRow }> {
  const link = await findLink(token, "SIGN");
  if (!link?.signatureRequestId) throw new ApiError(404, INVALID_LINK, "invalid_link");
  const request = await db.signatureRequest.findUniqueOrThrow({
    where: { id: link.signatureRequestId },
    select: signingSelect,
  });
  return { link, request };
}

type Loaded = Awaited<ReturnType<typeof loadSigning>>;

function signingState({ link, request }: Loaded): ClientSigningView["state"] {
  // An archived matter is read-only: its links show as no longer active, whatever their state.
  if (request.document.matter.archivedAt) return "revoked";
  if (request.status === "SIGNED") return "signed";
  if (request.status === "REVOKED") return "revoked";
  const state = linkState(link);
  if (state === "revoked" || state === "used") return "revoked";
  if (state === "expired" || (request.expiresAt && request.expiresAt.getTime() <= Date.now()))
    return "expired";
  return "open";
}

function toView(loaded: Loaded): ClientSigningView {
  const { request } = loaded;
  return {
    state: signingState(loaded),
    status: request.status,
    title: request.document.title,
    fileName: request.version.fileName,
    versionNumber: request.version.versionNumber,
    pageCount: request.version.pageCount,
    field: {
      page: request.fieldPage,
      x: request.fieldX,
      y: request.fieldY,
      width: request.fieldWidth,
      height: request.fieldHeight,
    },
    signerName: request.signerName,
    message: request.message,
    firm: "Vale & Hart LLP",
    reference: request.document.matter.reference,
    expiresAt: iso(request.expiresAt),
    signedAt: iso(request.signedAt),
    consentText: CONSENT_TEXT,
  };
}

/** Opening the link: SENT → VIEWED the first time (recorded once). */
export async function viewSigning(token: string): Promise<ClientSigningView> {
  const loaded = await loadSigning(token);
  if (signingState(loaded) === "open" && loaded.request.status === "SENT") {
    await db.$transaction(async (tx) => {
      const changed = await tx.$executeRaw`
        UPDATE signature_requests SET status = 'VIEWED', viewed_at = now()
         WHERE id = ${loaded.request.id}::uuid AND status = 'SENT'
           AND EXISTS (SELECT 1 FROM matters m WHERE m.id = matter_id AND m.archived_at IS NULL)`;
      if (changed === 1) {
        await recordActivity(tx, {
          matterId: loaded.request.matterId,
          type: "SIGNATURE_VIEWED",
          client: loaded.request.signerName,
          signatureRequestId: loaded.request.id,
          metadata: { title: loaded.request.document.title },
          notify: {
            title: `${loaded.request.signerName} opened “${loaded.request.document.title}” for signature (${loaded.request.document.matter.reference})`,
            href: `/matters/${loaded.request.matterId}`,
          },
        });
      }
    });
    return toView(await loadSigning(token));
  }
  return toView(loaded);
}

/** Opening the signing sheet: VIEWED → STARTED (recorded once). */
export async function startSigning(token: string): Promise<ClientSigningView> {
  let loaded = await loadSigning(token);
  if (signingState(loaded) !== "open")
    throw new ApiError(410, "This link can no longer be used to sign.", "link_closed");
  if (loaded.request.status === "SENT") {
    await viewSigning(token);
    loaded = await loadSigning(token);
  }
  if (loaded.request.status === "VIEWED") {
    await db.$transaction(async (tx) => {
      const changed = await tx.$executeRaw`
        UPDATE signature_requests SET status = 'STARTED', started_at = now()
         WHERE id = ${loaded.request.id}::uuid AND status = 'VIEWED'
           AND EXISTS (SELECT 1 FROM matters m WHERE m.id = matter_id AND m.archived_at IS NULL)`;
      if (changed === 1) {
        await recordActivity(tx, {
          matterId: loaded.request.matterId,
          type: "SIGNATURE_STARTED",
          client: loaded.request.signerName,
          signatureRequestId: loaded.request.id,
          metadata: { title: loaded.request.document.title },
        });
      }
    });
    loaded = await loadSigning(token);
  }
  return toView(loaded);
}

/** A short-lived URL to read the document (to review) or the signed copy (after signing). */
export async function signingDocumentUrl(
  token: string,
  download: boolean,
): Promise<{ url: string; fileName: string }> {
  const loaded = await loadSigning(token);
  const state = signingState(loaded);
  if (state === "signed" && loaded.request.signedVersion) {
    const { storageKey, fileName } = loaded.request.signedVersion;
    return {
      url: await getStorage().createReadUrl(
        storageKey,
        READ_URL_SECONDS,
        download ? fileName : undefined,
      ),
      fileName,
    };
  }
  if (state !== "open") throw new ApiError(410, "This link can no longer be used.", "link_closed");
  const { storageKey, fileName } = loaded.request.version;
  return {
    url: await getStorage().createReadUrl(
      storageKey,
      READ_URL_SECONDS,
      download ? fileName : undefined,
    ),
    fileName,
  };
}

/**
 * The client signs. A claim makes the attempt exclusive (a parallel attempt gets 409); the PDF
 * is stamped and stored; then one transaction records the SIGNED version, the evidence, the used
 * link, the activity, the notification and the emails. Signing an already signed request
 * returns the signed state (safe to retry).
 */
export async function signAsClient(
  token: string,
  input: SignatureInput,
  meta: { ip: string | null; userAgent: string | null },
): Promise<ClientSigningView> {
  let loaded = await loadSigning(token);
  const state = signingState(loaded);
  if (state === "signed") return toView(loaded);
  if (state !== "open")
    throw new ApiError(410, "This link can no longer be used to sign.", "link_closed");
  let png: Uint8Array;
  try {
    png = validateSignaturePng(input.image);
  } catch (error) {
    throw asUserError(error);
  }
  if (loaded.request.status !== "STARTED") {
    await startSigning(token);
    loaded = await loadSigning(token);
  }
  const { request, link } = loaded;

  // 1. Claim the request (exclusive for CLAIM_SECONDS) and read the signing time from the DB clock.
  const claimId = randomUUID();
  const signedAt = await db.$transaction(async (tx) => {
    await proveClaim(tx, claimId);
    if ((await lockMatter(tx, request.matterId)).archived)
      throw new ApiError(410, LINK_CLOSED, "link_closed");
    const claimed = await tx.$executeRaw`
      UPDATE signature_requests
         SET signing_claim_id = ${claimId}::uuid,
             signing_claim_expires_at = clock_timestamp() + make_interval(secs => ${CLAIM_SECONDS})
       WHERE id = ${request.id}::uuid AND status IN ('VIEWED', 'STARTED')
         AND (signing_claim_id IS NULL OR signing_claim_expires_at <= clock_timestamp())`;
    if (claimed !== 1)
      throw conflict("This document is already being signed. Please wait a moment.");
    const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    return now;
  });

  // 2. Stamp and store the signed PDF.
  const ip = meta.ip ?? "0.0.0.0";
  const userAgent = (meta.userAgent ?? "unknown").slice(0, 500);
  const out = await produceSignedPdf(
    {
      ...request.version,
      title: request.document.title,
      reference: request.document.matter.reference,
    },
    request.matterId,
    request.documentId,
    {
      page: request.fieldPage,
      x: request.fieldX,
      y: request.fieldY,
      width: request.fieldWidth,
      height: request.fieldHeight,
    },
    {
      fullName: input.fullName,
      method: input.method,
      png,
      ip,
      userAgent,
      role: "Client",
      email: request.signerEmail,
      requestId: request.id,
      signedAt,
    },
  );

  // 3. Record everything in one transaction (the database re-checks claim, link and hashes).
  const sourceVersionId = request.version.id;
  const documentTitle = request.document.title;
  const matterReference = request.document.matter.reference;
  const requesterEmail = request.requestedBy.email;
  const requesterName = request.requestedBy.name;
  try {
    await db.$transaction(async (tx) => {
      await proveClaim(tx, claimId);
      // Re-checked under the matter lock: archiving may have happened while the PDF was stamped.
      if ((await lockMatter(tx, request.matterId)).archived)
        throw new ApiError(410, LINK_CLOSED, "link_closed");
      const versionNumber = await insertSignedVersion(
        tx,
        request.matterId,
        request.documentId,
        sourceVersionId,
        out,
      );
      await tx.$executeRaw`
        UPDATE signature_requests
           SET status = 'SIGNED', signed_version_id = ${out.versionId}::uuid, signed_at = ${signedAt},
               signed_sha256 = ${out.sha256}, signature_method = ${input.method}::signature_method,
               signer_full_name = ${input.fullName}, signature_image_sha256 = ${out.imageSha256},
               consent_text = ${CONSENT_TEXT}, consent_at = ${signedAt}, signer_ip = ${ip}::inet,
               signer_user_agent = ${userAgent}, access_token_id = ${link.id}::uuid, access_token_purpose = 'SIGN'
         WHERE id = ${request.id}::uuid`;
      await tx.accessToken.update({ where: { id: link.id }, data: { consumedAt: new Date() } });
      await recordActivity(tx, {
        matterId: request.matterId,
        type: "SIGNATURE_SIGNED",
        client: request.signerName,
        signatureRequestId: request.id,
        metadata: { title: documentTitle, versionNumber, signer: input.fullName },
        notify: {
          title: `${request.signerName} signed “${documentTitle}” (${matterReference})`,
          href: `/matters/${request.matterId}`,
        },
      });
      await enqueueEmail(tx, {
        template: "SIGNED_COPY",
        to: request.signerEmail!,
        toName: request.signerName,
        matterId: request.matterId,
        data: { recipientName: request.signerName, title: documentTitle },
        attachmentVersionId: out.versionId,
      });
      await enqueueEmail(tx, {
        template: "ADMIN_DOCUMENT_SIGNED",
        to: requesterEmail,
        toName: requesterName,
        matterId: request.matterId,
        data: {
          recipientName: requesterName,
          title: documentTitle,
          reference: matterReference,
          signerName: input.fullName,
          appUrl: `${APP_URL()}/matters/${request.matterId}`,
        },
      });
      await tx.matter.update({ where: { id: request.matterId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    await removeQuietly([out.key]);
    throw error;
  }
  return toView(await loadSigning(token));
}
