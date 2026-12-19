import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { DEFAULT_MAX_UPLOAD_MB, type DocumentCategory } from "@/lib/domain";
import type {
  DocumentUpdateInput,
  UploadFinalizeInput,
  UploadRequestInput,
} from "@/lib/validation";
import type { AdminIdentity } from "@/server/auth/session";
import { db } from "@/server/db";
import { ApiError, conflict, notFound } from "@/server/http";
import { inspectPdf, PDF_MIME_TYPE, PdfRejectedError } from "@/server/pdf/inspect";
import { getStorage } from "@/server/storage";
import { sanitizeFileName, stagingKey, versionKey } from "@/server/storage/keys";
import { assertId, lockMatter, recordActivity, type Tx } from "./shared";

// ───────── Configuration ─────────

/** Upload window: the browser must upload and finalise within this time. */
export const UPLOAD_WINDOW_MINUTES = 15;
/** Lease held while one request validates and stores an upload (the database allows ≤ 5 min). */
const VALIDATION_LEASE_SECONDS = 180;
/** Lifetime of signed preview/download URLs. */
export const READ_URL_SECONDS = 60;

export function maxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB);
  return Math.floor((Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_UPLOAD_MB) * 1024 * 1024);
}

// ───────── Read models ─────────

export type VersionItem = {
  id: string;
  versionNumber: number;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
  kind: "ORIGINAL" | "CLIENT_UPLOAD" | "SIGNED";
  uploadedBy: string;
  createdAt: string;
};

export type DocumentItem = {
  id: string;
  title: string;
  category: DocumentCategory;
  origin: "FIRM" | "CLIENT";
  createdAt: string;
  archivedAt: string | null;
  versionCount: number;
  current: VersionItem;
};

export type DocumentDetail = DocumentItem & { versions: VersionItem[] };

const versionSelect = {
  id: true,
  versionNumber: true,
  fileName: true,
  sizeBytes: true,
  pageCount: true,
  sha256: true,
  kind: true,
  uploadedByType: true,
  createdAt: true,
  uploadedByAdmin: { select: { name: true } },
} satisfies Prisma.DocumentVersionSelect;

type VersionRow = Prisma.DocumentVersionGetPayload<{ select: typeof versionSelect }>;

/** Who added a version, as shown in the library: the admin, the client, or the stamped signed copy. */
export function uploaderLabel(v: Pick<VersionRow, "uploadedByType" | "kind" | "uploadedByAdmin">) {
  if (v.uploadedByAdmin) return v.uploadedByAdmin.name;
  if (v.uploadedByType === "CLIENT") return "Client";
  return v.kind === "SIGNED" ? "Signed copy" : "System";
}

const toVersion = (v: VersionRow): VersionItem => ({
  id: v.id,
  versionNumber: v.versionNumber,
  fileName: v.fileName,
  sizeBytes: v.sizeBytes,
  pageCount: v.pageCount,
  sha256: v.sha256,
  kind: v.kind,
  uploadedBy: uploaderLabel(v),
  createdAt: v.createdAt.toISOString(),
});

async function assertMatterExists(matterId: string) {
  assertId(matterId, "Matter");
  const matter = await db.matter.findUnique({ where: { id: matterId }, select: { id: true } });
  if (!matter) throw notFound("Matter");
}

/**
 * Documents of a matter with their current (highest) version, newest activity first. Archived
 * documents are listed separately (`archived: true`).
 */
export async function listDocuments(
  matterId: string,
  { archived = false }: { archived?: boolean } = {},
): Promise<DocumentItem[]> {
  await assertMatterExists(matterId);
  const documents = await db.document.findMany({
    where: { matterId, archivedAt: archived ? { not: null } : null },
    select: {
      id: true,
      title: true,
      category: true,
      origin: true,
      createdAt: true,
      archivedAt: true,
      _count: { select: { versions: true } },
      versions: { orderBy: { versionNumber: "desc" }, take: 1, select: versionSelect },
    },
  });
  return documents
    .filter((d) => d.versions.length > 0)
    .map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category,
      origin: d.origin,
      createdAt: d.createdAt.toISOString(),
      archivedAt: d.archivedAt?.toISOString() ?? null,
      versionCount: d._count.versions,
      current: toVersion(d.versions[0]),
    }))
    .sort((a, b) => b.current.createdAt.localeCompare(a.current.createdAt));
}

/** One document of a matter with every version, newest first. */
export async function getDocument(matterId: string, documentId: string): Promise<DocumentDetail> {
  assertId(matterId, "Matter");
  assertId(documentId, "Document");
  const document = await db.document.findFirst({
    where: { id: documentId, matterId },
    select: {
      id: true,
      title: true,
      category: true,
      origin: true,
      createdAt: true,
      archivedAt: true,
      versions: { orderBy: { versionNumber: "desc" }, select: versionSelect },
    },
  });
  if (!document || document.versions.length === 0) throw notFound("Document");
  const versions = document.versions.map(toVersion);
  return {
    id: document.id,
    title: document.title,
    category: document.category,
    origin: document.origin,
    createdAt: document.createdAt.toISOString(),
    archivedAt: document.archivedAt?.toISOString() ?? null,
    versionCount: versions.length,
    current: versions[0],
    versions,
  };
}

// ───────── Upload: request a signed URL ─────────

export type UploadTicket = {
  uploadId: string;
  uploadUrl: string;
  expiresAt: string;
  maxBytes: number;
};

/**
 * Step 1 of an upload. Checks the matter (and, for a new version, the document), the declared
 * file, then reserves a random staging key and returns a signed URL the browser uploads to
 * directly (the file does not pass through this server). The upload session records who may
 * finalise it and until when.
 */
export async function createUpload(
  matterId: string,
  input: UploadRequestInput,
  admin: AdminIdentity,
): Promise<UploadTicket> {
  assertId(matterId, "Matter");
  const maxBytes = maxUploadBytes();
  if (input.sizeBytes > maxBytes) {
    throw new ApiError(422, `The file is larger than ${maxBytes / 1024 / 1024} MB.`, "too_large", {
      sizeBytes: [`The file is larger than ${maxBytes / 1024 / 1024} MB.`],
    });
  }
  const matter = await db.matter.findUnique({
    where: { id: matterId },
    select: { archivedAt: true },
  });
  if (!matter) throw notFound("Matter");
  if (matter.archivedAt) throw conflict("This matter is archived. Restore it to upload documents.");
  if (input.documentId) {
    const document = await db.document.findFirst({
      where: { id: input.documentId, matterId },
      select: { archivedAt: true, origin: true },
    });
    if (!document) throw notFound("Document");
    if (document.archivedAt) throw conflict("This document is archived.");
  }

  await expireStaleUploads();

  const uploadId = randomUUID();
  const key = stagingKey(matterId, uploadId);
  const { url } = await getStorage().createUploadUrl(key);
  const expiresAt = new Date(Date.now() + UPLOAD_WINDOW_MINUTES * 60_000);
  await db.uploadSession.create({
    data: {
      id: uploadId,
      purpose: "FIRM_DOCUMENT",
      stagingKey: key,
      // Path separators and control characters never reach storage or download headers.
      declaredFileName: sanitizeFileName(input.fileName),
      declaredSizeBytes: input.sizeBytes,
      matterId,
      documentId: input.documentId ?? null,
      createdByAdminId: admin.id,
      expiresAt,
    },
  });
  return { uploadId, uploadUrl: url, expiresAt: expiresAt.toISOString(), maxBytes };
}

// ───────── Upload: finalise ─────────

/** Transaction-local proof of the lease (checked by the upload_sessions triggers). */
export const proveLease = (tx: Tx, leaseOwner: string) =>
  tx.$queryRaw`SELECT set_config('docket.upload_lease_owner', ${leaseOwner}, true)`;

async function rejectUpload(uploadId: string, leaseOwner: string, reason: string) {
  await db.$transaction(async (tx) => {
    await proveLease(tx, leaseOwner);
    await tx.$executeRaw`
      UPDATE upload_sessions SET status = 'REJECTED', rejection_reason = ${reason}
      WHERE id = ${uploadId}::uuid AND status = 'VALIDATING'`;
  });
}

export async function removeQuietly(keys: (string | null | undefined)[]) {
  const present = keys.filter((k): k is string => Boolean(k));
  try {
    await getStorage().remove(present);
  } catch (error) {
    // Left-over objects are harmless (never referenced); they are reported, not fatal.
    console.error("Storage cleanup failed:", (error as Error).message);
  }
}

/**
 * Step 2 of an upload, after the browser has PUT the file:
 *  1. claim the session (PENDING → VALIDATING) under a lease, reserving the final key;
 *  2. read the uploaded bytes and validate them as a PDF (signature, parse, encryption, size);
 *  3. store exactly those bytes under the final, never-overwritten key;
 *  4. in one transaction: create the document (first upload) or lock it and take the next
 *     version number, insert the immutable version, mark the session FINALIZED and record the
 *     activity event. The database re-checks the lease and the version at COMMIT.
 * Finalising an already finalised upload returns the same document (safe to retry). Rejected
 * or expired uploads can never create records; their objects are removed.
 */
export async function finalizeUpload(
  matterId: string,
  uploadId: string,
  input: UploadFinalizeInput,
  admin: AdminIdentity,
): Promise<DocumentDetail> {
  assertId(matterId, "Matter");
  assertId(uploadId, "Upload");
  const session = await db.uploadSession.findFirst({
    where: { id: uploadId, matterId, purpose: "FIRM_DOCUMENT", createdByAdminId: admin.id },
    select: {
      status: true,
      stagingKey: true,
      documentId: true,
      declaredFileName: true,
      declaredSizeBytes: true,
      rejectionReason: true,
      finalizedVersion: { select: { documentId: true } },
    },
  });
  if (!session) throw notFound("Upload");
  if (session.status === "FINALIZED" && session.finalizedVersion) {
    return getDocument(matterId, session.finalizedVersion.documentId);
  }
  if (session.status === "REJECTED") {
    throw new ApiError(422, session.rejectionReason ?? "The file was rejected.", "rejected");
  }
  if (session.status === "EXPIRED") {
    throw new ApiError(410, "This upload has expired. Please upload the file again.", "expired");
  }
  if (session.status === "VALIDATING") {
    throw conflict("This upload is already being processed.");
  }

  const isNewDocument = session.documentId === null;
  const title = input.title?.trim() || session.declaredFileName.replace(/\.pdf$/i, "").trim();
  if (isNewDocument && !input.category) {
    throw new ApiError(422, "Choose a category", "validation_error", {
      category: ["Choose a category"],
    });
  }

  // 1. Claim.
  const leaseOwner = randomUUID();
  const documentId = session.documentId ?? randomUUID();
  const versionId = randomUUID();
  const finalKey = versionKey(matterId, documentId, versionId);
  const claimed = await db.$transaction(async (tx) => {
    await proveLease(tx, leaseOwner);
    return tx.$executeRaw`
      UPDATE upload_sessions
         SET status = 'VALIDATING', lease_owner = ${leaseOwner}::uuid,
             lease_expires_at = clock_timestamp() + make_interval(secs => ${VALIDATION_LEASE_SECONDS}),
             claimed_at = now(), final_storage_key = ${finalKey}
       WHERE id = ${uploadId}::uuid AND status = 'PENDING' AND expires_at > clock_timestamp()`;
  });
  if (claimed !== 1) {
    await expireStaleUploads();
    const now = await db.uploadSession.findUnique({
      where: { id: uploadId },
      select: { status: true },
    });
    if (now?.status === "EXPIRED") {
      throw new ApiError(410, "This upload has expired. Please upload the file again.", "expired");
    }
    throw conflict("This upload is already being processed.");
  }

  // 2. Validate the actual bytes.
  const storage = getStorage();
  let inspected: { pageCount: number; sha256: string };
  let bytes: Uint8Array | null;
  try {
    bytes = await storage.read(session.stagingKey);
    if (!bytes) throw new PdfRejectedError("The file was not uploaded. Please try again.");
    if (bytes.length !== session.declaredSizeBytes) {
      throw new PdfRejectedError("The uploaded file does not match the selected file.");
    }
    inspected = await inspectPdf(bytes, maxUploadBytes());
  } catch (error) {
    const reason =
      error instanceof PdfRejectedError ? error.message : "The file could not be checked.";
    await rejectUpload(uploadId, leaseOwner, reason);
    await removeQuietly([session.stagingKey]);
    if (error instanceof PdfRejectedError) throw new ApiError(422, reason, "rejected");
    throw error;
  }

  // 3. Store the validated bytes under the final key (fails rather than overwrite).
  try {
    await storage.write(finalKey, bytes);
  } catch (error) {
    await rejectUpload(uploadId, leaseOwner, "The file could not be stored.").catch(() => {});
    await removeQuietly([session.stagingKey]);
    throw error;
  }

  // 4. Record everything in one transaction.
  try {
    await db.$transaction(async (tx) => {
      await proveLease(tx, leaseOwner);
      const { archived } = await lockMatter(tx, matterId);
      if (archived) throw conflict("This matter was archived during the upload.");

      if (isNewDocument) {
        await tx.document.create({
          data: { id: documentId, matterId, title, category: input.category!, origin: "FIRM" },
        });
      } else {
        // Lock the document so concurrent uploads take consecutive version numbers.
        const locked = await tx.$queryRaw<{ archived_at: Date | null }[]>`
          SELECT archived_at FROM documents
           WHERE id = ${documentId}::uuid AND matter_id = ${matterId}::uuid FOR UPDATE`;
        if (locked.length === 0) throw notFound("Document");
        if (locked[0].archived_at) throw conflict("This document was archived during the upload.");
      }
      const [{ next }] = await tx.$queryRaw<{ next: number }[]>`
        SELECT (coalesce(max(version_number), 0) + 1)::int AS next
          FROM document_versions WHERE document_id = ${documentId}::uuid`;

      await tx.documentVersion.create({
        data: {
          id: versionId,
          matterId,
          documentId,
          versionNumber: next,
          kind: "ORIGINAL",
          storageKey: finalKey,
          fileName: session.declaredFileName,
          mimeType: PDF_MIME_TYPE,
          sizeBytes: bytes.length,
          sha256: inspected.sha256,
          pageCount: inspected.pageCount,
          uploadedByType: "ADMIN",
          uploadedByAdminId: admin.id,
        },
      });
      await tx.$executeRaw`
        UPDATE upload_sessions
           SET status = 'FINALIZED', finalized_version_id = ${versionId}::uuid, finalized_at = now()
         WHERE id = ${uploadId}::uuid`;
      const document = await tx.document.findUniqueOrThrow({
        where: { id: documentId },
        select: { title: true },
      });
      await recordActivity(tx, {
        matterId,
        type: next === 1 ? "DOCUMENT_UPLOADED" : "DOCUMENT_VERSION_ADDED",
        admin,
        documentId,
        metadata: {
          title: document.title,
          versionNumber: next,
          fileName: session.declaredFileName,
        },
      });
      await tx.matter.update({ where: { id: matterId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    // Nothing was recorded: remove the stored object so no unreferenced file remains.
    await removeQuietly([finalKey, session.stagingKey]);
    await rejectUpload(uploadId, leaseOwner, "The document could not be saved.").catch(() => {});
    throw error;
  }

  await removeQuietly([session.stagingKey]);
  return getDocument(matterId, documentId);
}

// ───────── Cleanup ─────────

/**
 * Expires firm uploads whose window closed (PENDING) or whose validation lease lapsed
 * (VALIDATING), and deletes their objects. Runs opportunistically before each new upload;
 * the database refuses to expire anything still live, so this cannot race a finalisation.
 * (Client-request uploads also move their request, so they are expired by their own workflow.)
 */
export async function expireStaleUploads(): Promise<number> {
  const expired = await db.$queryRaw<{ staging_key: string; final_storage_key: string | null }[]>`
    UPDATE upload_sessions SET status = 'EXPIRED'
     WHERE purpose = 'FIRM_DOCUMENT'
       AND ((status = 'PENDING' AND expires_at <= clock_timestamp())
         OR (status = 'VALIDATING' AND lease_expires_at <= clock_timestamp()))
    RETURNING staging_key, final_storage_key`;
  if (expired.length > 0) {
    await removeQuietly(expired.flatMap((s) => [s.staging_key, s.final_storage_key]));
  }
  return expired.length;
}

// ───────── Preview / download ─────────

/**
 * A short-lived signed URL for one version, issued only after checking that the version
 * belongs to the given document and matter (ids from the URL are never trusted alone).
 */
export async function createVersionUrl(
  matterId: string,
  documentId: string,
  versionId: string,
  disposition: "inline" | "attachment",
): Promise<{ url: string; expiresAt: string; fileName: string }> {
  assertId(matterId, "Matter");
  assertId(documentId, "Document");
  assertId(versionId, "Version");
  const version = await db.documentVersion.findFirst({
    where: { id: versionId, documentId, matterId },
    select: { storageKey: true, fileName: true },
  });
  if (!version) throw notFound("Version");
  const url = await getStorage().createReadUrl(
    version.storageKey,
    READ_URL_SECONDS,
    disposition === "attachment" ? version.fileName : undefined,
  );
  return {
    url,
    expiresAt: new Date(Date.now() + READ_URL_SECONDS * 1000).toISOString(),
    fileName: version.fileName,
  };
}

// ───────── Organising: details, archive, restore ─────────

/** Locks the document row (after the matter row) and returns what the rules below need. */
async function lockDocument(tx: Tx, matterId: string, documentId: string) {
  assertId(documentId, "Document");
  const { archived: matterArchived } = await lockMatter(tx, matterId);
  const rows = await tx.$queryRaw<
    { title: string; category: DocumentCategory; archived_at: Date | null }[]
  >`
    SELECT title, category, archived_at FROM documents
     WHERE id = ${documentId}::uuid AND matter_id = ${matterId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound("Document");
  if (matterArchived)
    throw conflict("This matter is archived. Restore it to change its documents.");
  return rows[0];
}

/** Renames or re-categorises a document. Versions (the files) are never touched. */
export async function updateDocument(
  matterId: string,
  documentId: string,
  input: DocumentUpdateInput,
  admin: AdminIdentity,
): Promise<DocumentDetail> {
  await db.$transaction(async (tx) => {
    const current = await lockDocument(tx, matterId, documentId);
    if (current.archived_at) throw conflict("This document is archived. Restore it to edit it.");
    if (current.title === input.title && current.category === input.category) return;
    await tx.document.update({
      where: { id: documentId },
      data: { title: input.title, category: input.category },
    });
    await recordActivity(tx, {
      matterId,
      type: "DOCUMENT_UPDATED",
      admin,
      documentId,
      metadata: {
        title: input.title,
        previousTitle: current.title,
        category: input.category,
        previousCategory: current.category,
      },
    });
  });
  return getDocument(matterId, documentId);
}

/**
 * Archives a document: it leaves the library, search and the document index, and cannot be
 * versioned or signed. Refused while a client request or a signature is still in progress, so no
 * live client link ever points at an archived document.
 */
export async function archiveDocument(matterId: string, documentId: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const current = await lockDocument(tx, matterId, documentId);
    if (current.archived_at) return;
    const [openRequest, liveSignature] = await Promise.all([
      tx.documentRequest.count({
        where: {
          documentId,
          status: { in: ["REQUESTED", "CHANGES_REQUESTED", "SUBMITTED", "NEEDS_REVIEW"] },
        },
      }),
      tx.signatureRequest.count({
        where: { documentId, status: { in: ["SENT", "VIEWED", "STARTED"] } },
      }),
    ]);
    if (openRequest > 0) {
      throw conflict(
        "A client request for this document is still open. Accept or cancel it first.",
      );
    }
    if (liveSignature > 0) {
      throw conflict("A signature request for this document is in progress. Revoke it first.");
    }
    await tx.document.update({ where: { id: documentId }, data: { archivedAt: new Date() } });
    await recordActivity(tx, {
      matterId,
      type: "DOCUMENT_ARCHIVED",
      admin,
      documentId,
      metadata: { title: current.title },
    });
  });
  return getDocument(matterId, documentId);
}

export async function restoreDocument(matterId: string, documentId: string, admin: AdminIdentity) {
  await db.$transaction(async (tx) => {
    const current = await lockDocument(tx, matterId, documentId);
    if (!current.archived_at) return;
    await tx.document.update({ where: { id: documentId }, data: { archivedAt: null } });
    await recordActivity(tx, {
      matterId,
      type: "DOCUMENT_UPDATED",
      admin,
      documentId,
      metadata: { title: current.title, restored: true },
    });
  });
  return getDocument(matterId, documentId);
}
