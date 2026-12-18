import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Baseline,
  claimUpload,
  createBaseline,
  createClientUploadSession,
  createDocument,
  createDocumentRequest,
  createMatter,
  createToken,
  finalizeUpload,
  rejectUpload,
} from "./fixtures";
import {
  expectPgError,
  inTransaction,
  PgError,
  pool,
  proveUploadLease,
  resetDatabase,
  uuid,
  withoutTriggers,
  withTwoConnections,
} from "./helpers";

beforeEach(resetDatabase);
afterAll(() => pool.end());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function requestWithSession(b?: Baseline) {
  const base = b ?? (await createBaseline());
  const request = await createDocumentRequest(base);
  const token = await createToken("UPLOAD", { documentRequestId: request.id });
  const session = await createClientUploadSession(base, request.id, token.id);
  return { b: base, request, token, session };
}

const status = async (table: string, id: string) =>
  (await pool.query(`SELECT status FROM ${table} WHERE id = $1`, [id])).rows[0].status as string;

/** Brings a request to NEEDS_REVIEW (first submission) and then CHANGES_REQUESTED. */
async function requestAwaitingResubmission() {
  const ctx = await requestWithSession();
  const claim = await claimUpload(ctx.session.id, ctx.request.id);
  await inTransaction((c) => finalizeUpload(ctx.b, ctx.session.id, ctx.request.id, claim, c));
  await pool.query(
    `UPDATE document_requests SET status = 'CHANGES_REQUESTED', review_note = 'Scan is cropped',
       reviewed_at = now() WHERE id = $1`,
    [ctx.request.id],
  );
  await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [ctx.token.id]);
  const token2 = await createToken("UPLOAD", { documentRequestId: ctx.request.id });
  const docId = (
    await pool.query(`SELECT document_id FROM document_requests WHERE id = $1`, [ctx.request.id])
  ).rows[0].document_id as string;
  const session2 = await createClientUploadSession(ctx.b, ctx.request.id, token2.id, pool, docId);
  return { ...ctx, token2, session2, docId };
}

describe("document request lifecycle: REQUESTED → SUBMITTED → NEEDS_REVIEW", () => {
  it("runs the full successful flow", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    expect(await status("document_requests", request.id)).toBe("SUBMITTED");
    const result = await inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c));
    expect(result.updated).toBe(1);
    expect(await status("document_requests", request.id)).toBe("NEEDS_REVIEW");
    expect(await status("upload_sessions", session.id)).toBe("FINALIZED");
    await pool.query(
      `UPDATE document_requests SET status = 'ACCEPTED', accepted_at = now(), reviewed_at = now() WHERE id = $1`,
      [request.id],
    );
    expect(await status("document_requests", request.id)).toBe("ACCEPTED");
  });

  it("reverts a failed validation to the previous status without creating a version", async () => {
    const { request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await rejectUpload(session.id, request.id, claim);
    expect(await status("document_requests", request.id)).toBe("REQUESTED");
    const versions = await pool.query(`SELECT count(*)::int AS n FROM document_versions`);
    expect(versions.rows[0].n).toBe(1); // only the baseline firm version
    // The rejected session is final and cannot be reused.
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET status = 'VALIDATING' WHERE id = $1`, [session.id]),
      PgError.restrict,
      /is final/,
    );
  });

  it("runs a resubmission after changes were requested", async () => {
    const { b, request, session2, docId } = await requestAwaitingResubmission();
    const claim2 = await claimUpload(session2.id, request.id);
    const r = await inTransaction((c) =>
      finalizeUpload(b, session2.id, request.id, claim2, c, { versionNumber: 2 }),
    );
    expect(r.documentId).toBe(docId);
    expect(await status("document_requests", request.id)).toBe("NEEDS_REVIEW");
  });

  it("enforces request status rules (#16)", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    await expectPgError(
      pool.query(
        `INSERT INTO document_requests (id, matter_id, title, requested_by_id, status, updated_at)
         VALUES ($1, $2, 'x', $3, 'NEEDS_REVIEW', now())`,
        [uuid(), b.matter.id, b.admin.id],
      ),
      PgError.check,
      /must start as REQUESTED/,
    );
    await expectPgError(
      pool.query(`UPDATE document_requests SET status = 'CANCELLED' WHERE id = $1`, [request.id]),
      PgError.check,
      /status_rules/,
    );
    await expectPgError(
      pool.query(
        `UPDATE document_requests SET status = 'ACCEPTED', accepted_at = now(), reviewed_at = now() WHERE id = $1`,
        [request.id],
      ),
      PgError.check,
      /transition REQUESTED -> ACCEPTED/,
    );
  });

  it("freezes ACCEPTED and CANCELLED requests, forbids deletion and fixes the document (#28)", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const doc = await createDocument(b.matter.id, pool, "CLIENT");
    await pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
      request.id,
      doc.id,
    ]);
    const doc2 = await createDocument(b.matter.id, pool, "CLIENT");
    await expectPgError(
      pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
        request.id,
        doc2.id,
      ]),
      PgError.restrict,
      /cannot change once set/,
    );
    await expectPgError(
      pool.query(`DELETE FROM document_requests WHERE id = $1`, [request.id]),
      PgError.restrict,
      /cannot be deleted/,
    );
    await pool.query(
      `UPDATE document_requests SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1`,
      [request.id],
    );
    await expectPgError(
      pool.query(`UPDATE document_requests SET title = 'changed' WHERE id = $1`, [request.id]),
      PgError.restrict,
      /is final/,
    );
  });

  it("allows a document to belong to only one request (#17)", async () => {
    const b = await createBaseline();
    const r1 = await createDocumentRequest(b);
    const r2 = await createDocumentRequest(b);
    const doc = await createDocument(b.matter.id, pool, "CLIENT");
    await pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
      r1.id,
      doc.id,
    ]);
    await expectPgError(
      pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [r2.id, doc.id]),
      PgError.unique,
      /document_id/,
    );
  });
});

describe("M-4: leaving SUBMITTED requires this transaction's upload outcome", () => {
  it("rejects NEEDS_REVIEW for an invalid resubmission (session rejected, request marked for review)", async () => {
    const { request, session2 } = await requestAwaitingResubmission();
    const claim2 = await claimUpload(session2.id, request.id);
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, claim2.leaseOwner);
        await c.query(
          `UPDATE upload_sessions SET status = 'REJECTED', rejection_reason = 'Encrypted PDF' WHERE id = $1`,
          [session2.id],
        );
        await c.query(
          `UPDATE document_requests SET status = 'NEEDS_REVIEW', submitted_from_status = NULL WHERE id = $1`,
          [request.id],
        );
      }),
      PgError.check,
      /finalised in this transaction/,
    );
    expect(await status("document_requests", request.id)).toBe("SUBMITTED");
  });

  it("rejects NEEDS_REVIEW backed only by an earlier submission's finalised session", async () => {
    const { request, session2 } = await requestAwaitingResubmission();
    await claimUpload(session2.id, request.id);
    await expectPgError(
      pool.query(
        `UPDATE document_requests SET status = 'NEEDS_REVIEW', submitted_from_status = NULL WHERE id = $1`,
        [request.id],
      ),
      PgError.check,
      /finalised in this transaction/,
    );
  });

  it("rejects reverting a submission without rejecting or expiring the upload", async () => {
    const { request, session } = await requestWithSession();
    await claimUpload(session.id, request.id);
    await expectPgError(
      pool.query(
        `UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL WHERE id = $1`,
        [request.id],
      ),
      PgError.check,
      /rejected or expired in this transaction/,
    );
  });
});

describe("SUBMITTED ⇔ exactly one VALIDATING session, checked at commit (#38)", () => {
  it("rejects SUBMITTED without a validating session", async () => {
    const { request } = await requestWithSession();
    await expectPgError(
      pool.query(
        `UPDATE document_requests SET submitted_from_status = status, status = 'SUBMITTED', submitted_at = now()
         WHERE id = $1`,
        [request.id],
      ),
      PgError.check,
      /SUBMITTED but has 0 validating/,
    );
  });

  it("rejects a validating session whose request is not SUBMITTED", async () => {
    const { session } = await requestWithSession();
    const owner = uuid();
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, owner);
        await c.query(
          `UPDATE upload_sessions SET status = 'VALIDATING', lease_owner = $2,
             lease_expires_at = clock_timestamp() + interval '1 minute', final_storage_key = 'versions/x.pdf',
             claimed_at = now()
           WHERE id = $1`,
          [session.id, owner],
        );
      }),
      PgError.check,
      /has a validating upload session but is REQUESTED/,
    );
  });

  it("rejects a cleanup that expires the session without reverting the request", async () => {
    const { request, session } = await requestWithSession();
    await claimUpload(session.id, request.id, 1);
    await sleep(1200);
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET status = 'EXPIRED' WHERE id = $1`, [session.id]),
      PgError.check,
      /SUBMITTED but has 0 validating/,
    );
  });
});

describe("upload sessions: rules and transitions", () => {
  it("allows only one in-flight session per request (#13)", async () => {
    const { b, request, token } = await requestWithSession();
    await expectPgError(
      createClientUploadSession(b, request.id, token.id),
      PgError.unique,
      /one_in_flight_per_request/,
    );
  });

  it("enforces purpose rules (#14)", async () => {
    const { b } = await requestWithSession();
    const id = uuid();
    await expectPgError(
      pool.query(
        `INSERT INTO upload_sessions (id, purpose, staging_key, declared_file_name, declared_size_bytes, matter_id,
           created_by_admin_id, access_token_id, expires_at)
         VALUES ($1, 'FIRM_DOCUMENT', $2, 'a.pdf', 10, $3, $4, $5, now() + interval '30 minutes')`,
        [id, `staging/${id}.pdf`, b.matter.id, b.admin.id, uuid()],
      ),
      PgError.check,
      /purpose_rules/,
    );
  });

  it("must start PENDING without lease, key or version, and not already expired", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const token = await createToken("UPLOAD", { documentRequestId: request.id });
    const id = uuid();
    await expectPgError(
      pool.query(
        `INSERT INTO upload_sessions (id, purpose, staging_key, declared_file_name, declared_size_bytes, matter_id,
           document_request_id, access_token_id, lease_owner, lease_expires_at, expires_at)
         VALUES ($1, 'CLIENT_REQUEST', $2, 'a.pdf', 10, $3, $4, $5, $6, now() + interval '1 minute',
           now() + interval '30 minutes')`,
        [id, `staging/${id}.pdf`, b.matter.id, request.id, token.id, uuid()],
      ),
      PgError.check,
      /must start as PENDING without lease/,
    );
    await expectPgError(
      createClientUploadSession(b, request.id, token.id, pool, null, "-1 minute"),
      PgError.check,
      /already expired/,
    );
  });

  it("requires a rejection reason, a lease for VALIDATING, and allowed transitions only (#29)", async () => {
    const { request, session } = await requestWithSession();
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET status = 'FINALIZED' WHERE id = $1`, [session.id]),
      PgError.check,
      /transition PENDING -> FINALIZED/,
    );
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET status = 'VALIDATING' WHERE id = $1`, [session.id]),
      PgError.check,
      /status_rules/,
    );
    const claim = await claimUpload(session.id, request.id);
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, claim.leaseOwner);
        await c.query(`UPDATE upload_sessions SET status = 'REJECTED' WHERE id = $1`, [session.id]);
      }),
      PgError.check,
      /status_rules/,
    );
  });

  it("has the lease both-or-neither CHECK even when triggers are bypassed", async () => {
    const { session } = await requestWithSession();
    await expectPgError(
      withoutTriggers(async (c) => {
        await c.query(`UPDATE upload_sessions SET lease_owner = $2 WHERE id = $1`, [
          session.id,
          uuid(),
        ]);
      }),
      PgError.check,
      /status_rules/,
    );
  });

  it("fixes the staging key, reserved final key, target and declared file; forbids deletion", async () => {
    const { request, session } = await requestWithSession();
    for (const set of [
      `staging_key = 'staging/other.pdf'`,
      `declared_size_bytes = 99`,
      `expires_at = now() + interval '1 day'`,
    ]) {
      await expectPgError(
        pool.query(`UPDATE upload_sessions SET ${set} WHERE id = $1`, [session.id]),
        PgError.restrict,
        /are fixed/,
      );
    }
    const claim = await claimUpload(session.id, request.id);
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, claim.leaseOwner);
        await c.query(
          `UPDATE upload_sessions SET final_storage_key = 'versions/other.pdf' WHERE id = $1`,
          [session.id],
        );
      }),
      PgError.restrict,
      /reserved final storage key cannot change/,
    );
    await expectPgError(
      pool.query(`DELETE FROM upload_sessions WHERE id = $1`, [session.id]),
      PgError.restrict,
      /cannot be deleted/,
    );
  });

  it("produces at most one version per session (#15)", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    const first = await inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c));
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET finalized_version_id = $2 WHERE id = $1`, [
        session.id,
        first.versionId,
      ]),
      PgError.restrict,
      /is final/,
    );
  });
});

describe("L-1: upload leases and finalisation binding", () => {
  it("rejects claiming without proving the lease owner, or with a lease above the maximum", async () => {
    const { session } = await requestWithSession();
    await expectPgError(
      pool.query(
        `UPDATE upload_sessions SET status = 'VALIDATING', lease_owner = $2,
           lease_expires_at = clock_timestamp() + interval '1 minute', final_storage_key = 'versions/a.pdf',
           claimed_at = now()
         WHERE id = $1`,
        [session.id, uuid()],
      ),
      PgError.check,
      /invalid upload claim/,
    );
    const owner = uuid();
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, owner);
        await c.query(
          `UPDATE upload_sessions SET status = 'VALIDATING', lease_owner = $2,
             lease_expires_at = clock_timestamp() + interval '1 hour', final_storage_key = 'versions/a.pdf',
             claimed_at = now()
           WHERE id = $1`,
          [session.id, owner],
        );
      }),
      PgError.check,
      /invalid upload claim/,
    );
  });

  it("rejects finalising, rejecting or renewing by anyone but the lease owner", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await expectPgError(
      inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c, { proof: uuid() })),
      PgError.check,
      /only the current lease owner/,
    );
    await expectPgError(
      inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c, { proof: null })),
      PgError.check,
      /only the current lease owner/,
    );
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, uuid());
        await c.query(
          `UPDATE upload_sessions SET lease_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`,
          [session.id],
        );
      }),
      PgError.check,
      /only the current lease owner/,
    );
  });

  it("rejects finalisation after the lease expired, checked at commit", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id, 2);
    await expectPgError(
      inTransaction(async (c) => {
        await finalizeUpload(b, session.id, request.id, claim, c);
        await c.query("SELECT pg_sleep(2.3)");
      }),
      PgError.check,
      /no longer held/,
    );
    expect(await status("upload_sessions", session.id)).toBe("VALIDATING");
  });

  it("rejects a version whose storage key differs from the reserved final key", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await expectPgError(
      inTransaction((c) =>
        finalizeUpload(b, session.id, request.id, claim, c, {
          storageKey: `versions/${uuid()}.pdf`,
        }),
      ),
      PgError.check,
      /under the reserved key/,
    );
  });

  it("rejects finalising a client upload with a version of the wrong kind", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await expectPgError(
      inTransaction((c) =>
        finalizeUpload(b, session.id, request.id, claim, c, { kind: "ORIGINAL" }),
      ),
      PgError.check,
      /must produce a CLIENT_UPLOAD version/,
    );
  });

  it("never lets cleanup take a session whose lease is still held, however old it is", async () => {
    const { request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id, 60);
    // A slow but live operation: claimed long ago, lease renewed by its owner.
    await inTransaction(async (c) => {
      await proveUploadLease(c, claim.leaseOwner);
      await c.query(
        `UPDATE upload_sessions SET claimed_at = now() - interval '20 minutes',
           lease_expires_at = clock_timestamp() + interval '60 seconds' WHERE id = $1`,
        [session.id],
      );
    });
    await expectPgError(
      inTransaction(async (c) => {
        await c.query(`UPDATE upload_sessions SET status = 'EXPIRED' WHERE id = $1`, [session.id]);
        await c.query(
          `UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL WHERE id = $1`,
          [request.id],
        );
      }),
      PgError.check,
      /lease is still held/,
    );
    expect(await status("upload_sessions", session.id)).toBe("VALIDATING");
  });

  it("rejects expiring a pending upload before its upload window closed", async () => {
    const { session } = await requestWithSession();
    await expectPgError(
      pool.query(`UPDATE upload_sessions SET status = 'EXPIRED' WHERE id = $1`, [session.id]),
      PgError.check,
      /upload window closed/,
    );
  });
});

describe("cleanup vs finalisation (#35, #37)", () => {
  const CLEANUP = `
    UPDATE upload_sessions SET status = 'EXPIRED', lease_owner = $2, lease_expires_at = clock_timestamp()
     WHERE id = $1 AND ((status = 'PENDING' AND expires_at < clock_timestamp())
                     OR (status = 'VALIDATING' AND lease_expires_at < clock_timestamp()))`;
  const REVERT = `UPDATE document_requests SET status = submitted_from_status, submitted_from_status = NULL
                  WHERE id = $1 AND status = 'SUBMITTED'`;

  it("expires a session whose lease lapsed and reverts the request", async () => {
    const { request, session } = await requestWithSession();
    await claimUpload(session.id, request.id, 1);
    await sleep(1200);
    const claimed = await inTransaction(async (c) => {
      const res = await c.query(CLEANUP, [session.id, uuid()]);
      await c.query(REVERT, [request.id]);
      return res.rowCount;
    });
    expect(claimed).toBe(1);
    expect(await status("upload_sessions", session.id)).toBe("EXPIRED");
    expect(await status("document_requests", request.id)).toBe("REQUESTED");
  });

  it("lets exactly one of a concurrent cleanup and finalisation win", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id, 1);
    await sleep(1200);
    let finaliserError: unknown;
    await withTwoConnections(async (cleaner, finaliser) => {
      await cleaner.query("BEGIN");
      const claimed = await cleaner.query(CLEANUP, [session.id, uuid()]);
      await cleaner.query(REVERT, [request.id]);
      await finaliser.query("BEGIN");
      const finalising = finalizeUpload(b, session.id, request.id, claim, finaliser).then(
        () => undefined,
        (e: unknown) => e,
      );
      await cleaner.query("COMMIT");
      finaliserError = await finalising;
      expect(claimed.rowCount).toBe(1);
    });
    // The finaliser lost: its lease had lapsed and the session is now EXPIRED (final).
    expect(finaliserError).toMatchObject({ code: expect.stringMatching(/^(23514|23001)$/) });
    expect((finaliserError as Error).message).toMatch(/lease|is final|not allowed/);
    expect(await status("upload_sessions", session.id)).toBe("EXPIRED");
    const versions = await pool.query(
      `SELECT count(*)::int AS n FROM document_versions WHERE kind = 'CLIENT_UPLOAD'`,
    );
    expect(versions.rows[0].n).toBe(0);
  });
});

describe("cross-matter integrity for requests and uploads (#1, #27)", () => {
  it("rejects an upload session whose request belongs to another matter", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const token = await createToken("UPLOAD", { documentRequestId: request.id });
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    const id = uuid();
    await expectPgError(
      pool.query(
        `INSERT INTO upload_sessions (id, purpose, staging_key, declared_file_name, declared_size_bytes, matter_id,
           document_request_id, access_token_id, expires_at)
         VALUES ($1, 'CLIENT_REQUEST', $2, 'a.pdf', 10, $3, $4, $5, now() + interval '30 minutes')`,
        [id, `staging/${id}.pdf`, otherMatter.id, request.id, token.id],
      ),
      PgError.foreignKey,
      /matter_id_document_request_id/,
    );
  });

  it("rejects an upload session whose document belongs to another matter", async () => {
    const b = await createBaseline();
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    const otherDoc = await createDocument(otherMatter.id);
    const id = uuid();
    await expectPgError(
      pool.query(
        `INSERT INTO upload_sessions (id, purpose, staging_key, declared_file_name, declared_size_bytes, matter_id,
           document_id, created_by_admin_id, expires_at)
         VALUES ($1, 'FIRM_DOCUMENT', $2, 'a.pdf', 10, $3, $4, $5, now() + interval '30 minutes')`,
        [id, `staging/${id}.pdf`, b.matter.id, otherDoc.id, b.admin.id],
      ),
      PgError.foreignKey,
      /matter_id_document_id/,
    );
  });

  it("rejects a document request whose document belongs to another matter", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    const otherDoc = await createDocument(otherMatter.id, pool, "CLIENT");
    await expectPgError(
      pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
        request.id,
        otherDoc.id,
      ]),
      PgError.foreignKey,
      /matter_id_document_id/,
    );
  });

  it("rejects an upload token that belongs to a different request", async () => {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const other = await createDocumentRequest(b);
    const otherToken = await createToken("UPLOAD", { documentRequestId: other.id });
    await expectPgError(
      createClientUploadSession(b, request.id, otherToken.id),
      PgError.foreignKey,
      /document_request_id_access_token_id/,
    );
  });

  it("rejects a client-upload version linked to a request for a different document (#27)", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c));
    const otherDoc = await createDocument(b.matter.id, pool, "CLIENT");
    const id = uuid();
    await expectPgError(
      pool.query(
        `INSERT INTO document_versions (id, matter_id, document_id, version_number, kind, storage_key, file_name,
           mime_type, size_bytes, sha256, page_count, uploaded_by_type, document_request_id)
         VALUES ($1, $2, $3, 1, 'CLIENT_UPLOAD', $4, 'a.pdf', 'application/pdf', 10, $5, 1, 'CLIENT', $6)`,
        [id, b.matter.id, otherDoc.id, `versions/${id}.pdf`, "a".repeat(64), request.id],
      ),
      PgError.foreignKey,
      /document_id_document_request_id/,
    );
  });

  it("rejects a resubmission session for a different document than the request's (#27)", async () => {
    const { b, request, token, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    await inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c));
    const otherDoc = await createDocument(b.matter.id, pool, "CLIENT");
    await expectPgError(
      createClientUploadSession(b, request.id, token.id, pool, otherDoc.id),
      PgError.foreignKey,
      /document_request_id_document_id/,
    );
  });
});

describe("upload links must be live (UPLOAD token validity)", () => {
  async function requestAndToken(expiresIn = "7 days") {
    const b = await createBaseline();
    const request = await createDocumentRequest(b);
    const token = await createToken("UPLOAD", { documentRequestId: request.id }, pool, expiresIn);
    return { b, request, token };
  }

  it("rejects creating a session with a revoked, consumed or expired link", async () => {
    const revoked = await requestAndToken();
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [
      revoked.token.id,
    ]);
    await expectPgError(
      createClientUploadSession(revoked.b, revoked.request.id, revoked.token.id),
      PgError.check,
      /upload link is revoked, used or expired/,
    );

    await resetDatabase();
    const consumed = await requestAndToken();
    await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [
      consumed.token.id,
    ]);
    await expectPgError(
      createClientUploadSession(consumed.b, consumed.request.id, consumed.token.id),
      PgError.check,
      /upload link is revoked, used or expired/,
    );

    await resetDatabase();
    const expired = await requestAndToken("1 second");
    await sleep(1200);
    await expectPgError(
      createClientUploadSession(expired.b, expired.request.id, expired.token.id),
      PgError.check,
      /upload link is revoked, used or expired/,
    );
  });

  it("rejects claiming a session after its link was revoked", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(b, request.id, token.id);
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [token.id]);
    await expectPgError(
      claimUpload(session.id, request.id),
      PgError.check,
      /upload link is revoked, used or expired/,
    );
    expect(await status("upload_sessions", session.id)).toBe("PENDING");
  });

  it("rejects claiming after the link expired", async () => {
    const { b, request, token } = await requestAndToken("2 seconds");
    const session = await createClientUploadSession(b, request.id, token.id);
    await sleep(2200);
    await expectPgError(
      claimUpload(session.id, request.id),
      PgError.check,
      /upload link is revoked, used or expired/,
    );
  });

  it("rejects finalising when the link was revoked during validation (checked at commit)", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(b, request.id, token.id);
    const claim = await claimUpload(session.id, request.id);
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [token.id]);
    await expectPgError(
      inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c)),
      PgError.check,
      /upload link became invalid before commit/,
    );
    // Rejecting the upload is still possible after revocation.
    await rejectUpload(session.id, request.id, claim);
    expect(await status("upload_sessions", session.id)).toBe("REJECTED");
    expect(await status("document_requests", request.id)).toBe("REQUESTED");
  });

  it("rejects finalising when the link was consumed by another transaction", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(b, request.id, token.id);
    const claim = await claimUpload(session.id, request.id);
    await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
    await expectPgError(
      inTransaction((c) => finalizeUpload(b, session.id, request.id, claim, c)),
      PgError.check,
      /upload link became invalid before commit/,
    );
  });

  it("accepts consuming the link in the finalising transaction", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(b, request.id, token.id);
    const claim = await claimUpload(session.id, request.id);
    await inTransaction(async (c) => {
      await finalizeUpload(b, session.id, request.id, claim, c);
      await c.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
    });
    expect(await status("document_requests", request.id)).toBe("NEEDS_REVIEW");
    const t = await pool.query(`SELECT consumed_at FROM access_tokens WHERE id = $1`, [token.id]);
    expect(t.rows[0].consumed_at).not.toBeNull();
  });

  it("accepts consuming the link before the FINALIZED update in the finalising transaction", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(b, request.id, token.id);
    const claim = await claimUpload(session.id, request.id);
    await inTransaction(async (c) => {
      await c.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
      await finalizeUpload(b, session.id, request.id, claim, c);
    });
    expect(await status("upload_sessions", session.id)).toBe("FINALIZED");
  });

  it("still lets cleanup expire a pending session whose link was revoked", async () => {
    const { b, request, token } = await requestAndToken();
    const session = await createClientUploadSession(
      b,
      request.id,
      token.id,
      pool,
      null,
      "1 second",
    );
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [token.id]);
    await sleep(1200);
    await pool.query(`UPDATE upload_sessions SET status = 'EXPIRED' WHERE id = $1`, [session.id]);
    expect(await status("upload_sessions", session.id)).toBe("EXPIRED");
  });
});

describe("finalisation must create its version in the same transaction (xmin read from the row)", () => {
  it("rejects finalising with a version that was written by an earlier transaction", async () => {
    const { b, request, session } = await requestWithSession();
    const claim = await claimUpload(session.id, request.id);
    // Earlier transaction: create the request's document and a CLIENT_UPLOAD version under the
    // reserved key (everything else about it is valid).
    const docId = (await createDocument(b.matter.id, pool, "CLIENT")).id;
    await pool.query(`UPDATE document_requests SET document_id = $2 WHERE id = $1`, [
      request.id,
      docId,
    ]);
    const versionId = uuid();
    await pool.query(
      `INSERT INTO document_versions (id, matter_id, document_id, version_number, kind, storage_key, file_name,
         mime_type, size_bytes, sha256, page_count, uploaded_by_type, document_request_id)
       VALUES ($1, $2, $3, 1, 'CLIENT_UPLOAD', $4, 'a.pdf', 'application/pdf', 10, $5, 1, 'CLIENT', $6)`,
      [versionId, b.matter.id, docId, claim.finalKey, "c".repeat(64), request.id],
    );
    // Finalising transaction reuses that version instead of creating one.
    await expectPgError(
      inTransaction(async (c) => {
        await proveUploadLease(c, claim.leaseOwner);
        await c.query(
          `UPDATE upload_sessions SET status = 'FINALIZED', finalized_version_id = $2, finalized_at = now()
           WHERE id = $1`,
          [session.id, versionId],
        );
        await c.query(
          `UPDATE document_requests SET status = 'NEEDS_REVIEW', submitted_from_status = NULL WHERE id = $1`,
          [request.id],
        );
      }),
      PgError.check,
      /must be created by this finalisation/,
    );
  });
});
