import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  acquireClaim,
  adminSign,
  completeClientSignature,
  createAdmin,
  createAdminSession,
  createBaseline,
  createClient,
  createClientSignatureRequest,
  createDocument,
  createMatter,
  createOriginalVersion,
  createToken,
  heldClaims,
  insertClientRequest,
  insertSignedVersion,
  viewStartAndClaim,
} from "./fixtures";
import {
  expectPgError,
  inTransaction,
  PgError,
  pool,
  proveSigningClaim,
  resetDatabase,
  uuid,
  withoutTriggers,
  withTwoConnections,
} from "./helpers";

beforeEach(resetDatabase);
afterAll(() => pool.end());

async function signedClientRequest(leaseSeconds = 120, tokenExpiresIn = "7 days") {
  const b = await createBaseline();
  const req = await createClientSignatureRequest(b);
  const token = await createToken("SIGN", { signatureRequestId: req.id }, pool, tokenExpiresIn);
  const claimId = await viewStartAndClaim(req.id, leaseSeconds);
  return { b, req, token, claimId };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("signature requests: one signer per PDF version", () => {
  it("allows one active-or-signed request per version, and a new one after revocation (#6)", async () => {
    const b = await createBaseline();
    const first = await createClientSignatureRequest(b);
    await expectPgError(createClientSignatureRequest(b), PgError.unique, /one_signer_per_version/);
    await pool.query(
      `UPDATE signature_requests SET status = 'REVOKED', revoked_at = now() WHERE id = $1`,
      [first.id],
    );
    await expect(createClientSignatureRequest(b)).resolves.toBeDefined();
  });

  it("rejects signing a signed copy (#7)", async () => {
    const { b, req, token } = await signedClientRequest();
    const signed = await inTransaction((c) => completeClientSignature(b, req.id, token.id, c));
    await expectPgError(
      createClientSignatureRequest(b, pool, signed.id),
      PgError.check,
      /signed version cannot be signed again/,
    );
  });

  it("rejects a signature field outside the page (#8)", async () => {
    const b = await createBaseline();
    const outside: Record<string, string>[] = [
      { field_page: "0" },
      { field_x: "-0.1" },
      { field_width: "0" },
      { field_x: "0.6", field_width: "0.5" },
      { field_y: "0.95", field_height: "0.1" },
    ];
    for (const o of outside) {
      await expectPgError(insertClientRequest(b, o), PgError.check, /field_on_page/);
    }
  });

  it("requires consistent signer details (#9)", async () => {
    const b = await createBaseline();
    const missing: Record<string, string>[] = [
      { signer_email: "NULL" },
      { expires_at: "NULL" },
      { client_id: "NULL" },
    ];
    for (const o of missing) {
      await expectPgError(insertClientRequest(b, o), PgError.check, /signer_rules/);
    }
    await expectPgError(
      insertClientRequest(b, { signer_admin_id: `'${b.admin.id}'` }),
      PgError.check,
      /signer_rules/,
    );
  });

  it("requires the client signer to be the matter's client", async () => {
    const b = await createBaseline();
    const stranger = await createClient(pool, "Another Client Ltd.");
    await expectPgError(
      insertClientRequest(b, { client_id: `'${stranger.id}'` }),
      PgError.foreignKey,
      /matter_id_client_id/,
    );
  });

  it("rejects creating a request that has already expired", async () => {
    const b = await createBaseline();
    await expectPgError(
      insertClientRequest(b, { expires_at: "now() - interval '1 minute'" }),
      PgError.check,
      /already expired/,
    );
  });
});

describe("M-2: request details and hashes are bound and frozen", () => {
  it("rejects a source_sha256 that is not the source version's hash", async () => {
    const b = await createBaseline();
    await expectPgError(
      insertClientRequest(b, { source_sha256: `'${"f".repeat(64)}'` }),
      PgError.check,
      /source_sha256 does not match/,
    );
  });

  it("rejects a signed_sha256 that is not the signed version's hash", async () => {
    const { b, req, token } = await signedClientRequest();
    await expectPgError(
      inTransaction((c) =>
        completeClientSignature(b, req.id, token.id, c, { signed_sha256: `'${"e".repeat(64)}'` }),
      ),
      PgError.check,
      /signed_sha256 does not match/,
    );
  });

  it("freezes source hash, version, signer, field placement and request details", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    const v2 = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 2);
    for (const set of [
      `source_sha256 = '${"d".repeat(64)}'`,
      `document_version_id = '${v2.id}'`,
      `signer_email = 'other@example.example'`,
      `signer_name = 'Someone Else'`,
      `field_x = 0.2`,
      `field_page = 3`,
      `message = 'changed'`,
      `requested_by_id = '${(await createAdmin(pool, "Other")).id}'`,
      `sent_at = now()`,
    ]) {
      await expectPgError(
        pool.query(`UPDATE signature_requests SET ${set} WHERE id = $1`, [req.id]),
        PgError.restrict,
        /fixed/,
      );
    }
  });

  it("allows the link expiry to be extended but never shortened or cleared", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await pool.query(
      `UPDATE signature_requests SET expires_at = expires_at + interval '1 day' WHERE id = $1`,
      [req.id],
    );
    await expectPgError(
      pool.query(
        `UPDATE signature_requests SET expires_at = expires_at - interval '2 days' WHERE id = $1`,
        [req.id],
      ),
      PgError.restrict,
      /only be extended/,
    );
  });

  it("writes lifecycle timestamps and evidence only through their own transitions", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await expectPgError(
      pool.query(`UPDATE signature_requests SET viewed_at = now() WHERE id = $1`, [req.id]),
      PgError.restrict,
      /viewed_at/,
    );
    await expectPgError(
      pool.query(`UPDATE signature_requests SET signer_ip = '10.0.0.1' WHERE id = $1`, [req.id]),
      PgError.restrict,
      /evidence is written only/,
    );
    await expectPgError(
      pool.query(`UPDATE signature_requests SET revoked_at = now() WHERE id = $1`, [req.id]),
      PgError.restrict,
      /revoked_at/,
    );
  });

  it("requires revoked_at for REVOKED", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await expectPgError(
      pool.query(`UPDATE signature_requests SET status = 'REVOKED' WHERE id = $1`, [req.id]),
      PgError.check,
      /status_rules/,
    );
  });
});

describe("signature requests: transitions and terminal states (#24, #28)", () => {
  it("allows only SENT→VIEWED→STARTED→SIGNED and →REVOKED", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await expectPgError(
      pool.query(`UPDATE signature_requests SET status = 'SIGNED' WHERE id = $1`, [req.id]),
      PgError.check,
      /transition SENT -> SIGNED/,
    );
  });

  it("requires a client request to start as SENT", async () => {
    const b = await createBaseline();
    await expectPgError(
      insertClientRequest(b, {
        status: "'STARTED'",
        viewed_at: "now()",
        started_at: "now()",
      }),
      PgError.check,
      /invalid initial status/,
    );
  });

  it("freezes SIGNED and REVOKED requests", async () => {
    const { b, req, token } = await signedClientRequest();
    await inTransaction((c) => completeClientSignature(b, req.id, token.id, c));
    await expectPgError(
      pool.query(`UPDATE signature_requests SET message = 'changed' WHERE id = $1`, [req.id]),
      PgError.restrict,
      /is final/,
    );
    await expectPgError(
      pool.query(`DELETE FROM signature_requests WHERE id = $1`, [req.id]),
      PgError.restrict,
      /cannot be deleted/,
    );

    const v2 = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 3);
    const r2 = await createClientSignatureRequest(b, pool, v2.id);
    await pool.query(
      `UPDATE signature_requests SET status = 'REVOKED', revoked_at = now() WHERE id = $1`,
      [r2.id],
    );
    await expectPgError(
      pool.query(`UPDATE signature_requests SET status = 'SENT' WHERE id = $1`, [r2.id]),
      PgError.restrict,
      /is final/,
    );
  });
});

describe("signature requests: credential, evidence and provenance", () => {
  it("commits a complete client signature in one transaction (#41, client order)", async () => {
    const { b, req, token } = await signedClientRequest();
    const out = await inTransaction((c) => completeClientSignature(b, req.id, token.id, c));
    const { rows } = await pool.query(
      `SELECT status, signed_version_id FROM signature_requests WHERE id = $1`,
      [req.id],
    );
    expect(rows[0]).toEqual({ status: "SIGNED", signed_version_id: out.id });
  });

  it("rejects a signing token that belongs to another request or is a download grant (#19)", async () => {
    const { b, req } = await signedClientRequest();
    const v3 = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 3);
    const otherReq = await createClientSignatureRequest(b, pool, v3.id);
    const foreignToken = await createToken("SIGN", { signatureRequestId: otherReq.id });
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, foreignToken.id, c)),
      PgError.foreignKey,
      /access_token/,
    );
    const grant = await createToken("SIGNED_COPY_DOWNLOAD", { signatureRequestId: req.id });
    await expectPgError(
      inTransaction((c) =>
        completeClientSignature(b, req.id, grant.id, c, {
          access_token_purpose: "'SIGNED_COPY_DOWNLOAD'",
        }),
      ),
      PgError.check,
      /composite_fk_completeness/,
    );
  });

  it("requires every evidence field, including IP and user agent (#10, #25)", async () => {
    for (const missing of [
      "signer_ip",
      "signer_user_agent",
      "consent_text",
      "consent_at",
      "signature_method",
      "signer_full_name",
      "signature_image_sha256",
    ]) {
      await resetDatabase();
      const { b, req, token } = await signedClientRequest();
      await expectPgError(
        inTransaction((c) =>
          completeClientSignature(b, req.id, token.id, c, { [missing]: "NULL" }),
        ),
        PgError.check,
        /signed_evidence/,
      );
    }
  });

  it("rejects timestamps out of order (#25)", async () => {
    const { b, req, token } = await signedClientRequest();
    await expectPgError(
      inTransaction((c) =>
        completeClientSignature(b, req.id, token.id, c, {
          consent_at: "now() + interval '1 hour'",
        }),
      ),
      PgError.check,
      /timestamp_order/,
    );
  });

  it("rejects a signed output with the wrong kind, parent or document (#22)", async () => {
    const { b, req, token, claimId } = await signedClientRequest();
    const sign = (versionId: string, sha: string) =>
      inTransaction(async (c) => {
        await proveSigningClaim(c, claimId);
        await c.query(
          `UPDATE signature_requests SET status = 'SIGNED', signed_version_id = $2, signed_at = now(),
             signed_sha256 = $3, signature_method = 'TYPED', signer_full_name = 'Alistair Finch',
             signature_image_sha256 = $3, consent_text = 'I agree.', consent_at = now(),
             signer_ip = '203.0.113.7', signer_user_agent = 'UA', access_token_id = $4,
             access_token_purpose = 'SIGN'
           WHERE id = $1`,
          [req.id, versionId, sha, token.id],
        );
      });
    // Wrong kind: an ORIGINAL version as output.
    const original = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 5);
    await expectPgError(sign(original.id, original.sha256), PgError.check, /signed output must be/);
    // Wrong parent: a SIGNED version derived from a different source version.
    const otherSource = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 6);
    await expectPgError(
      inTransaction(async (c) => {
        await proveSigningClaim(c, claimId);
        const out = await insertSignedVersion(b.matter.id, b.document.id, otherSource.id, 7, c);
        await c.query(
          `UPDATE signature_requests SET status = 'SIGNED', signed_version_id = $2, signed_at = now(),
             signed_sha256 = $3, signature_method = 'TYPED', signer_full_name = 'Alistair Finch',
             signature_image_sha256 = $3, consent_text = 'I agree.', consent_at = now(),
             signer_ip = '203.0.113.7', signer_user_agent = 'UA', access_token_id = $4,
             access_token_purpose = 'SIGN'
           WHERE id = $1`,
          [req.id, out.id, out.sha256, token.id],
        );
      }),
      PgError.check,
      /signed output must be/,
    );
    // Different document: the signed copy cannot even be derived from this source.
    const doc2 = await createDocument(b.matter.id);
    await expectPgError(
      inTransaction((c) => insertSignedVersion(b.matter.id, doc2.id, b.version.id, 1, c)),
      PgError.foreignKey,
      /parent_version_id/,
    );
  });
});

describe("M-1: signing claims enforced by the database", () => {
  it("rejects taking over a claim that is still held", async () => {
    const { req } = await signedClientRequest();
    const thief = uuid();
    await expectPgError(
      inTransaction(async (c) => {
        await proveSigningClaim(c, thief);
        await c.query(
          `UPDATE signature_requests SET signing_claim_id = $2,
             signing_claim_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`,
          [req.id, thief],
        );
      }),
      PgError.check,
      /claimed by another signing attempt/,
    );
  });

  it("rejects acquiring a claim without proving it, or for longer than the maximum lease", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await pool.query(
      `UPDATE signature_requests SET status = 'VIEWED', viewed_at = now() WHERE id = $1`,
      [req.id],
    );
    await expectPgError(
      pool.query(
        `UPDATE signature_requests SET signing_claim_id = $2,
           signing_claim_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`,
        [req.id, uuid()],
      ),
      PgError.check,
      /invalid signing claim acquisition/,
    );
    const claimId = uuid();
    await expectPgError(
      inTransaction(async (c) => {
        await proveSigningClaim(c, claimId);
        await c.query(
          `UPDATE signature_requests SET signing_claim_id = $2,
             signing_claim_expires_at = clock_timestamp() + interval '1 hour' WHERE id = $1`,
          [req.id, claimId],
        );
      }),
      PgError.check,
      /invalid signing claim acquisition/,
    );
  });

  it("lets only the holder renew, keeps the claim id, and forbids release", async () => {
    const { req, claimId } = await signedClientRequest();
    await inTransaction(async (c) => {
      await proveSigningClaim(c, claimId);
      await c.query(
        `UPDATE signature_requests SET signing_claim_expires_at = clock_timestamp() + interval '2 minutes'
         WHERE id = $1`,
        [req.id],
      );
    });
    await expectPgError(
      inTransaction(async (c) => {
        await proveSigningClaim(c, uuid());
        await c.query(
          `UPDATE signature_requests SET signing_claim_expires_at = clock_timestamp() + interval '2 minutes'
           WHERE id = $1`,
          [req.id],
        );
      }),
      PgError.check,
      /invalid signing claim renewal/,
    );
    await expectPgError(
      pool.query(
        `UPDATE signature_requests SET signing_claim_id = NULL, signing_claim_expires_at = NULL WHERE id = $1`,
        [req.id],
      ),
      PgError.restrict,
      /cannot be released/,
    );
  });

  it("rejects changing or extending the claim in the transition to SIGNED", async () => {
    const { b, req, token } = await signedClientRequest();
    await expectPgError(
      inTransaction((c) =>
        completeClientSignature(b, req.id, token.id, c, {
          signing_claim_expires_at: "clock_timestamp() + interval '4 minutes'",
        }),
      ),
      PgError.check,
      /claim cannot change in the transition to SIGNED/,
    );
    const other = uuid();
    await expectPgError(
      inTransaction((c) =>
        completeClientSignature(b, req.id, token.id, c, { signing_claim_id: `'${other}'` }, other),
      ),
      PgError.check,
      /claim cannot change in the transition to SIGNED/,
    );
  });

  it("rejects signing without proving the claim (#42)", async () => {
    const { b, req, token } = await signedClientRequest();
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c, {}, null)),
      PgError.check,
      /unexpired claim held by this transaction/,
    );
  });

  it("rejects a commit whose claim expires before COMMIT (lease checked at commit)", async () => {
    const { b, req, token } = await signedClientRequest(2);
    await expectPgError(
      inTransaction(async (c) => {
        await completeClientSignature(b, req.id, token.id, c);
        await c.query("SELECT pg_sleep(2.3)");
      }),
      PgError.check,
      /no longer held/,
    );
  });

  it("refuses to commit with a claim that was lost to another attempt (#32)", async () => {
    // Our attempt's claim expires; another attempt acquires the request; we then try to sign while
    // still proving our old claim. The database rejects it, whatever SQL the caller uses.
    const { b, req, token, claimId: ours } = await signedClientRequest(1);
    await sleep(1200);
    const theirs = await acquireClaim(req.id);
    expect(theirs.acquired).toBe(true);
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c, {}, ours)),
      PgError.check,
      /unexpired claim held by this transaction/,
    );
    heldClaims.set(req.id, theirs.claimId);
    await expect(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c)),
    ).resolves.toBeDefined();
  });

  it("lets exactly one of two concurrent attempts claim the request (#31)", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    await pool.query(
      `UPDATE signature_requests SET status = 'VIEWED', viewed_at = now() WHERE id = $1`,
      [req.id],
    );
    const CLAIM = `
      UPDATE signature_requests
         SET signing_claim_id = $2, signing_claim_expires_at = clock_timestamp() + interval '2 minutes'
       WHERE id = $1 AND status IN ('VIEWED', 'STARTED')
         AND (signing_claim_id IS NULL OR signing_claim_expires_at <= clock_timestamp())`;
    await withTwoConnections(async (c1, c2) => {
      const a = uuid();
      const z = uuid();
      await c1.query("BEGIN");
      await c2.query("BEGIN");
      await proveSigningClaim(c1, a);
      await proveSigningClaim(c2, z);
      const first = await c1.query(CLAIM, [req.id, a]);
      const secondPromise = c2.query(CLAIM, [req.id, z]); // blocks on the row lock
      await c1.query("COMMIT");
      const second = await secondPromise;
      await c2.query("COMMIT");
      expect(first.rowCount).toBe(1);
      expect(second.rowCount).toBe(0);
    });
    // Even a caller that skips the WHERE guard cannot steal the committed claim.
    await expectPgError(
      inTransaction(async (c) => {
        const z = uuid();
        await proveSigningClaim(c, z);
        await c.query(
          `UPDATE signature_requests SET signing_claim_id = $2,
             signing_claim_expires_at = clock_timestamp() + interval '1 minute' WHERE id = $1`,
          [req.id, z],
        );
      }),
      PgError.check,
      /claimed by another signing attempt/,
    );
  });
});

describe("M-3: the client's link must be live when signing", () => {
  it("rejects signing with a revoked link", async () => {
    const { b, req, token } = await signedClientRequest();
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [token.id]);
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c)),
      PgError.check,
      /revoked, used or expired/,
    );
  });

  it("rejects signing with a link consumed earlier", async () => {
    const { b, req, token } = await signedClientRequest();
    await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c)),
      PgError.check,
      /revoked, used or expired/,
    );
  });

  it("rejects signing with an expired link", async () => {
    const { b, req, token } = await signedClientRequest(120, "1 second");
    await sleep(1200);
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c)),
      PgError.check,
      /revoked, used or expired/,
    );
  });

  it("rejects signing after the request itself expired", async () => {
    const b = await createBaseline();
    const req = await insertClientRequest(b, { expires_at: "now() + interval '1 second'" });
    const token = await createToken("SIGN", { signatureRequestId: req.id });
    await viewStartAndClaim(req.id);
    await sleep(1200);
    await expectPgError(
      inTransaction((c) => completeClientSignature(b, req.id, token.id, c)),
      PgError.check,
      /revoked, used or expired/,
    );
  });

  it("accepts consuming the link in the same transaction as signing", async () => {
    const { b, req, token } = await signedClientRequest();
    await expect(
      inTransaction(async (c) => {
        await completeClientSignature(b, req.id, token.id, c);
        await c.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
      }),
    ).resolves.toBeUndefined();
  });

  it("rejects consuming the link before the SIGNED transition in the same transaction", async () => {
    const { b, req, token } = await signedClientRequest();
    await expectPgError(
      inTransaction(async (c) => {
        await c.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [token.id]);
        await completeClientSignature(b, req.id, token.id, c);
      }),
      PgError.check,
      /revoked, used or expired/,
    );
  });
});

describe("admin signing", () => {
  it("commits version + SIGNED request in one transaction (#41, admin order)", async () => {
    const b = await createBaseline();
    const session = await createAdminSession(b.admin.id);
    await expect(inTransaction((c) => adminSign(b, session.id, c))).resolves.toBeDefined();
  });

  it("rejects another admin's session, and revoked or expired sessions (#21)", async () => {
    const b = await createBaseline();
    const other = await createAdmin(pool, "Other Admin");
    const otherSession = await createAdminSession(other.id);
    await expectPgError(
      inTransaction((c) => adminSign(b, otherSession.id, c)),
      PgError.foreignKey,
      /admin_session_id_signer_admin_id/,
    );
    for (const opts of [{ revoked: true }, { idleIn: "-1 minute" }, { expiresIn: "-1 minute" }]) {
      const s = await createAdminSession(b.admin.id, opts);
      await expectPgError(
        inTransaction((c) => adminSign(b, s.id, c)),
        PgError.check,
        /not a valid session/,
      );
    }
  });

  it("requires evidence, a proven claim and a valid lease for admin signatures", async () => {
    const b = await createBaseline();
    const session = await createAdminSession(b.admin.id);
    await expectPgError(
      inTransaction((c) => adminSign(b, session.id, c, { omit: "signer_ip" })),
      PgError.check,
      /signed_evidence/,
    );
    await expectPgError(
      inTransaction((c) => adminSign(b, session.id, c, { proof: null })),
      PgError.check,
      /valid claim held by this transaction/,
    );
    await expectPgError(
      inTransaction((c) => adminSign(b, session.id, c, { claimSeconds: 3600 })),
      PgError.check,
      /valid claim held by this transaction/,
    );
    await expectPgError(
      inTransaction(async (c) => {
        await adminSign(b, session.id, c, { claimSeconds: 1 });
        await c.query("SELECT pg_sleep(1.3)");
      }),
      PgError.check,
      /no longer held/,
    );
    await expectPgError(
      inTransaction((c) => adminSign(b, session.id, c, { sourceSha256: "f".repeat(64) })),
      PgError.check,
      /source_sha256 does not match/,
    );
  });
});

describe("unique signed output (defence in depth)", () => {
  it("has a unique index on signed_version_id even when triggers are bypassed", async () => {
    const { b, req, token } = await signedClientRequest();
    const out = await inTransaction((c) => completeClientSignature(b, req.id, token.id, c));
    await expectPgError(
      withoutTriggers(async (c) => {
        const v3 = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 9, c);
        const r2 = await insertClientRequest(b, {}, c, v3.id);
        // Make r2 an otherwise fully valid SIGNED row (copying req's evidence) so that only the
        // unique index on signed_version_id can reject it.
        await c.query(
          `UPDATE signature_requests r2 SET (status, viewed_at, started_at, signed_at, signed_sha256,
             signature_method, signer_full_name, consent_text, consent_at, signature_image_sha256, signer_ip,
             signer_user_agent, signing_claim_id, signing_claim_expires_at, access_token_id,
             access_token_purpose, signed_version_id) =
             (SELECT status, viewed_at, started_at, signed_at, signed_sha256, signature_method,
                signer_full_name, consent_text, consent_at, signature_image_sha256, signer_ip,
                signer_user_agent, signing_claim_id, signing_claim_expires_at, access_token_id,
                access_token_purpose, signed_version_id
              FROM signature_requests WHERE id = $2)
           WHERE r2.id = $1`,
          [r2.id, req.id],
        );
      }),
      PgError.unique,
      /signed_version_id/,
    );
    expect(out.id).toBeDefined();
  });
});

describe("cross-matter integrity for signatures (#1)", () => {
  it("rejects a request whose version belongs to another matter", async () => {
    const b = await createBaseline();
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    const otherDoc = await createDocument(otherMatter.id);
    const otherVersion = await createOriginalVersion(otherMatter.id, otherDoc.id, b.admin.id);
    await expectPgError(
      createClientSignatureRequest(b, pool, otherVersion.id),
      PgError.foreignKey,
      /matter_id_document_id_document_version/,
    );
  });
});
