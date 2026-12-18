import type pg from "pg";
import { hex64, inTransaction, pool, proveSigningClaim, proveUploadLease, uuid } from "./helpers";

type Q = Pick<pg.PoolClient, "query">;

const one = async <T = Record<string, unknown>>(q: Q, sql: string, params: unknown[]) =>
  (await q.query(sql, params)).rows[0] as T;

// ─── Basic records ──────────────────────────────────────────────────────────

export async function createAdmin(q: Q = pool, name = "Eleanor Vance") {
  return one<{ id: string }>(
    q,
    `INSERT INTO admin_users (id, email, name, password_hash, updated_at)
     VALUES ($1, $2, $3, 'argon2-hash', now()) RETURNING id`,
    [uuid(), `${uuid()}@valehart.example`, name],
  );
}

export async function createAdminSession(
  adminId: string,
  opts: { revoked?: boolean; expiresIn?: string; idleIn?: string } = {},
  q: Q = pool,
) {
  return one<{ id: string }>(
    q,
    `INSERT INTO admin_sessions (id, token_hash, admin_user_id, created_at, idle_expires_at, expires_at, revoked_at)
     VALUES ($1, $2, $3, now() - interval '1 hour',
             now() + $4::interval, now() + $5::interval, CASE WHEN $6 THEN now() END)
     RETURNING id`,
    [
      uuid(),
      hex64(uuid()),
      adminId,
      opts.idleIn ?? "2 hours",
      opts.expiresIn ?? "12 hours",
      opts.revoked ?? false,
    ],
  );
}

export async function createClient(q: Q = pool, name = "Northstar Properties Ltd.") {
  return one<{ id: string }>(
    q,
    `INSERT INTO clients (id, name, contact_name, email, updated_at)
     VALUES ($1, $2, 'Alistair Finch', 'a.finch@northstar.example', now()) RETURNING id`,
    [uuid(), name],
  );
}

let referenceCounter = 0;
export async function createMatter(adminId: string, clientId: string, q: Q = pool) {
  referenceCounter += 1;
  return one<{ id: string; client_id: string }>(
    q,
    `INSERT INTO matters (id, reference, title, practice_area, opened_on, client_id, created_by_id, updated_at)
     VALUES ($1, $2, 'Commercial Lease Agreement', 'Commercial Real Estate', '2026-11-04', $3, $4, now())
     RETURNING id, client_id`,
    [uuid(), `MAT-2026-${String(100 + referenceCounter).padStart(3, "0")}`, clientId, adminId],
  );
}

export async function createDocument(
  matterId: string,
  q: Q = pool,
  origin: "FIRM" | "CLIENT" = "FIRM",
) {
  return one<{ id: string }>(
    q,
    `INSERT INTO documents (id, matter_id, title, category, origin)
     VALUES ($1, $2, 'Commercial Lease Agreement.pdf', 'LEASE', $3) RETURNING id`,
    [uuid(), matterId, origin],
  );
}

export async function createOriginalVersion(
  matterId: string,
  documentId: string,
  adminId: string,
  versionNumber = 1,
  q: Q = pool,
  storageKey?: string,
) {
  const id = uuid();
  return one<{ id: string; sha256: string }>(
    q,
    `INSERT INTO document_versions (id, matter_id, document_id, version_number, kind, storage_key, file_name,
       mime_type, size_bytes, sha256, page_count, uploaded_by_type, uploaded_by_admin_id)
     VALUES ($1, $2, $3, $4, 'ORIGINAL', $5, 'Commercial Lease Agreement.pdf', 'application/pdf', 1024, $6, 14,
       'ADMIN', $7)
     RETURNING id, sha256`,
    [
      id,
      matterId,
      documentId,
      versionNumber,
      storageKey ?? `versions/${id}.pdf`,
      hex64(id),
      adminId,
    ],
  );
}

export async function insertSignedVersion(
  matterId: string,
  documentId: string,
  parentVersionId: string,
  versionNumber: number,
  q: Q,
  storageKey?: string,
) {
  const id = uuid();
  return one<{ id: string; sha256: string; storage_key: string }>(
    q,
    `INSERT INTO document_versions (id, matter_id, document_id, version_number, kind, storage_key, file_name,
       mime_type, size_bytes, sha256, page_count, uploaded_by_type, parent_version_id)
     VALUES ($1, $2, $3, $4, 'SIGNED', $5, 'Commercial Lease Agreement (signed).pdf', 'application/pdf', 2048, $6,
       15, 'SYSTEM', $7)
     RETURNING id, sha256, storage_key`,
    [
      id,
      matterId,
      documentId,
      versionNumber,
      storageKey ?? `signed/${id}.pdf`,
      hex64(`b${id}`),
      parentVersionId,
    ],
  );
}

/** Admin, client, matter, firm document and its v1 — the starting point of most tests. */
export async function createBaseline(q: Q = pool) {
  const admin = await createAdmin(q);
  const client = await createClient(q);
  const matter = await createMatter(admin.id, client.id, q);
  const document = await createDocument(matter.id, q);
  const version = await createOriginalVersion(matter.id, document.id, admin.id, 1, q);
  return { admin, client, matter, document, version };
}

export type Baseline = Awaited<ReturnType<typeof createBaseline>>;

// ─── Signature requests ─────────────────────────────────────────────────────

/** Columns of a valid client signature request; individual values (SQL expressions) can be overridden. */
export function clientRequestColumns(b: Baseline, versionId = b.version.id) {
  return {
    id: `'${uuid()}'`,
    matter_id: `'${b.matter.id}'`,
    document_id: `'${b.document.id}'`,
    document_version_id: `'${versionId}'`,
    source_sha256: `(SELECT sha256 FROM document_versions WHERE id = '${versionId}')`,
    signer_type: "'CLIENT'",
    signer_name: "'Alistair Finch'",
    signer_email: "'a.finch@northstar.example'",
    client_id: `'${b.matter.client_id}'`,
    requested_by_id: `'${b.admin.id}'`,
    status: "'SENT'",
    field_page: "12",
    field_x: "0.1",
    field_y: "0.7",
    field_width: "0.5",
    field_height: "0.08",
    expires_at: "now() + interval '7 days'",
    sent_at: "now() - interval '3 minutes'",
    updated_at: "now()",
  } as Record<string, string>;
}

/** Inserts a client signature request; test-only values are inlined so any column can be overridden. */
export async function insertClientRequest(
  b: Baseline,
  overrides: Record<string, string> = {},
  q: Q = pool,
  versionId = b.version.id,
) {
  const cols = { ...clientRequestColumns(b, versionId), ...overrides };
  const names = Object.keys(cols);
  return one<{ id: string }>(
    q,
    `INSERT INTO signature_requests (${names.join(", ")})
     VALUES (${names.map((n) => cols[n]).join(", ")}) RETURNING id`,
    [],
  );
}

export async function createClientSignatureRequest(
  b: Baseline,
  q: Q = pool,
  versionId = b.version.id,
) {
  return insertClientRequest(b, {}, q, versionId);
}

export async function createToken(
  purpose: "SIGN" | "UPLOAD" | "SIGNED_COPY_DOWNLOAD",
  target: { signatureRequestId?: string; documentRequestId?: string },
  q: Q = pool,
  expiresIn = "7 days",
) {
  return one<{ id: string }>(
    q,
    `INSERT INTO access_tokens (id, token_hash, purpose, signature_request_id, document_request_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + $6::interval) RETURNING id`,
    [
      uuid(),
      hex64(uuid()),
      purpose,
      target.signatureRequestId ?? null,
      target.documentRequestId ?? null,
      expiresIn,
    ],
  );
}

/** The claim each request currently holds in these tests (the service keeps it in memory). */
export const heldClaims = new Map<string, string>();

/** Acquires a signing claim the way the signing service does: conditional update + proof. */
export async function acquireClaim(requestId: string, leaseSeconds = 120, claimId = uuid()) {
  const res = await inTransaction(async (c) => {
    await proveSigningClaim(c, claimId);
    return c.query(
      `UPDATE signature_requests
          SET signing_claim_id = $2, signing_claim_expires_at = clock_timestamp() + make_interval(secs => $3)
        WHERE id = $1 AND status IN ('VIEWED', 'STARTED')
          AND (signing_claim_id IS NULL OR signing_claim_expires_at <= clock_timestamp())`,
      [requestId, claimId, leaseSeconds],
    );
  });
  if (res.rowCount === 1) heldClaims.set(requestId, claimId);
  return { claimId, acquired: res.rowCount === 1 };
}

/** Moves a client request to STARTED and acquires a signing claim. Returns the claim id. */
export async function viewStartAndClaim(requestId: string, leaseSeconds = 120) {
  await pool.query(
    `UPDATE signature_requests SET status = 'VIEWED', viewed_at = now() - interval '2 minutes' WHERE id = $1`,
    [requestId],
  );
  await pool.query(
    `UPDATE signature_requests SET status = 'STARTED', started_at = now() - interval '1 minute' WHERE id = $1`,
    [requestId],
  );
  const { claimId } = await acquireClaim(requestId, leaseSeconds);
  return claimId;
}

/**
 * Completes a client signature the way the signing service will: within one transaction, prove the
 * claim, insert the SIGNED version (parent = source) and mark the request SIGNED with full evidence.
 * `overrides` replaces individual column assignments (SQL expressions), e.g. { signer_ip: "NULL" }.
 * `claimId` defaults to the claim acquired for this request; pass null to omit the proof.
 */
export async function completeClientSignature(
  b: Baseline,
  requestId: string,
  tokenId: string,
  q: Q,
  overrides: Record<string, string> = {},
  claimId: string | null = heldClaims.get(requestId) ?? null,
) {
  if (claimId) await proveSigningClaim(q, claimId);
  const out = await insertSignedVersion(b.matter.id, b.document.id, b.version.id, 2, q);
  const columns: Record<string, string> = {
    status: "'SIGNED'",
    signed_version_id: `'${out.id}'`,
    signed_at: "now()",
    signed_sha256: `'${out.sha256}'`,
    signature_method: "'TYPED'",
    signer_full_name: "'Alistair Finch'",
    signature_image_sha256: `'${hex64("c0ffee")}'`,
    consent_text: "'I agree to sign this document electronically.'",
    consent_at: "now()",
    signer_ip: "'203.0.113.7'",
    signer_user_agent: "'Mozilla/5.0 (test)'",
    access_token_id: `'${tokenId}'`,
    access_token_purpose: "'SIGN'",
    ...overrides,
  };
  await q.query(
    `UPDATE signature_requests SET ${Object.entries(columns)
      .map(([k, v]) => `${k} = ${v}`)
      .join(", ")}
     WHERE id = $1`,
    [requestId],
  );
  return out;
}

/** Admin signing: prove the claim, insert the SIGNED version, then the request directly as SIGNED. */
export async function adminSign(
  b: Baseline,
  sessionId: string,
  q: Q,
  opts: {
    signerAdminId?: string;
    claimSeconds?: number;
    omit?: string;
    proof?: string | null;
    overrides?: Record<string, string>;
    sourceSha256?: string;
  } = {},
) {
  const claimId = uuid();
  const proof = opts.proof === undefined ? claimId : opts.proof;
  if (proof) await proveSigningClaim(q, proof);
  const out = await insertSignedVersion(b.matter.id, b.document.id, b.version.id, 2, q);
  const columns: Record<string, string> = {
    signed_at: "now()",
    signed_sha256: `'${out.sha256}'`,
    signature_method: "'TYPED'",
    signer_full_name: "'Eleanor Vance'",
    signature_image_sha256: `'${hex64("beef")}'`,
    consent_text: "'I agree to sign this document electronically.'",
    consent_at: "now()",
    signer_ip: "'198.51.100.4'",
    signer_user_agent: "'Mozilla/5.0 (admin)'",
    signing_claim_id: `'${claimId}'`,
    signing_claim_expires_at: `clock_timestamp() + make_interval(secs => ${opts.claimSeconds ?? 120})`,
    ...opts.overrides,
  };
  if (opts.omit) delete columns[opts.omit];
  if (opts.omit === "signing_claim_id") delete columns.signing_claim_expires_at;
  const names = Object.keys(columns);
  await q.query(
    `INSERT INTO signature_requests (id, matter_id, document_id, document_version_id, source_sha256, signer_type,
       signer_name, signer_admin_id, admin_session_id, requested_by_id, status, field_page, field_x, field_y,
       field_width, field_height, signed_version_id, updated_at, ${names.join(", ")})
     VALUES ($1, $2, $3, $4, $5, 'ADMIN', 'Eleanor Vance', $6, $7, $8, 'SIGNED', 2, 0.1, 0.6, 0.5, 0.08, $9, now(),
       ${names.map((n) => columns[n]).join(", ")})`,
    [
      uuid(),
      b.matter.id,
      b.document.id,
      b.version.id,
      opts.sourceSha256 ?? b.version.sha256,
      opts.signerAdminId ?? b.admin.id,
      sessionId,
      b.admin.id,
      out.id,
    ],
  );
  return out;
}

// ─── Document requests & uploads ────────────────────────────────────────────

export async function createDocumentRequest(b: Baseline, q: Q = pool) {
  return one<{ id: string }>(
    q,
    `INSERT INTO document_requests (id, matter_id, title, requested_by_id, updated_at)
     VALUES ($1, $2, 'Board resolution approving the lease', $3, now()) RETURNING id`,
    [uuid(), b.matter.id, b.admin.id],
  );
}

export async function createClientUploadSession(
  b: Baseline,
  requestId: string,
  tokenId: string,
  q: Q = pool,
  documentId: string | null = null,
  expiresIn = "30 minutes",
) {
  const id = uuid();
  return one<{ id: string }>(
    q,
    `INSERT INTO upload_sessions (id, purpose, staging_key, declared_file_name, declared_size_bytes, matter_id,
       document_request_id, access_token_id, document_id, expires_at)
     VALUES ($1, 'CLIENT_REQUEST', $2, 'board-resolution.pdf', 4096, $3, $4, $5, $6, now() + $7::interval)
     RETURNING id`,
    [id, `staging/${id}.pdf`, b.matter.id, requestId, tokenId, documentId, expiresIn],
  );
}

export type UploadClaim = { leaseOwner: string; finalKey: string };

/** Claim: PENDING → VALIDATING with a proven lease and a reserved final key; request → SUBMITTED. */
export async function claimUpload(
  sessionId: string,
  requestId: string,
  leaseSeconds = 60,
): Promise<UploadClaim> {
  const leaseOwner = uuid();
  const finalKey = `versions/${uuid()}.pdf`;
  await inTransaction(async (c) => {
    await proveUploadLease(c, leaseOwner);
    await c.query(
      `UPDATE upload_sessions SET status = 'VALIDATING', lease_owner = $2,
         lease_expires_at = clock_timestamp() + make_interval(secs => $3),
         final_storage_key = $4, claimed_at = now()
       WHERE id = $1 AND status = 'PENDING'`,
      [sessionId, leaseOwner, leaseSeconds, finalKey],
    );
    await c.query(
      `UPDATE document_requests SET submitted_from_status = status, status = 'SUBMITTED', submitted_at = now()
       WHERE id = $1`,
      [requestId],
    );
  });
  return { leaseOwner, finalKey };
}

/**
 * Successful finalisation of a client submission: proves the lease, creates the document on the
 * first submission (or the next version on a resubmission), finalises the session and moves the
 * request to NEEDS_REVIEW.
 */
export async function finalizeUpload(
  b: Baseline,
  sessionId: string,
  requestId: string,
  claim: UploadClaim,
  q: Q,
  opts: {
    storageKey?: string;
    proof?: string | null;
    versionNumber?: number;
    kind?: "CLIENT_UPLOAD" | "ORIGINAL";
  } = {},
) {
  const proof = opts.proof === undefined ? claim.leaseOwner : opts.proof;
  if (proof) await proveUploadLease(q, proof);
  const existing = await q.query(`SELECT document_id FROM document_requests WHERE id = $1`, [
    requestId,
  ]);
  let documentId = existing.rows[0].document_id as string | null;
  if (!documentId) {
    documentId = (await createDocument(b.matter.id, q, "CLIENT")).id;
    await q.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
      requestId,
      documentId,
    ]);
  }
  const versionId = uuid();
  const storageKey = opts.storageKey ?? claim.finalKey;
  if (opts.kind === "ORIGINAL") {
    await createOriginalVersion(
      b.matter.id,
      documentId,
      b.admin.id,
      opts.versionNumber ?? 1,
      q,
      storageKey,
    );
    const row = await q.query(`SELECT id FROM document_versions WHERE storage_key = $1`, [
      storageKey,
    ]);
    return finishFinalize(q, sessionId, requestId, claim, row.rows[0].id as string, documentId);
  }
  await q.query(
    `INSERT INTO document_versions (id, matter_id, document_id, version_number, kind, storage_key, file_name,
       mime_type, size_bytes, sha256, page_count, uploaded_by_type, document_request_id)
     VALUES ($1, $2, $3, $4, 'CLIENT_UPLOAD', $5, 'board-resolution.pdf', 'application/pdf', 4096, $6, 2,
       'CLIENT', $7)`,
    [
      versionId,
      b.matter.id,
      documentId,
      opts.versionNumber ?? 1,
      storageKey,
      hex64(versionId),
      requestId,
    ],
  );
  return finishFinalize(q, sessionId, requestId, claim, versionId, documentId);
}

async function finishFinalize(
  q: Q,
  sessionId: string,
  requestId: string,
  claim: UploadClaim,
  versionId: string,
  documentId: string,
) {
  const res = await q.query(
    `UPDATE upload_sessions SET status = 'FINALIZED', finalized_version_id = $2, finalized_at = now()
     WHERE id = $1 AND status = 'VALIDATING' AND lease_owner = $3`,
    [sessionId, versionId, claim.leaseOwner],
  );
  await q.query(
    `UPDATE document_requests SET status = 'NEEDS_REVIEW', submitted_from_status = NULL WHERE id = $1`,
    [requestId],
  );
  return { documentId, versionId, updated: res.rowCount };
}

/** Kept for readability in first-submission tests. */
export const finalizeFirstUpload = finalizeUpload;

/** Validation failed: the lease owner rejects the session and the request reverts. */
export async function rejectUpload(sessionId: string, requestId: string, claim: UploadClaim) {
  await inTransaction(async (c) => {
    await proveUploadLease(c, claim.leaseOwner);
    await c.query(
      `UPDATE upload_sessions SET status = 'REJECTED', rejection_reason = 'Not a valid PDF' WHERE id = $1`,
      [sessionId],
    );
    await c.query(
      `UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL
       WHERE id = $1`,
      [requestId],
    );
  });
}
