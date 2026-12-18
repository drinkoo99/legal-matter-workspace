import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createBaseline,
  createClientSignatureRequest,
  createDocument,
  createDocumentRequest,
  createMatter,
  createOriginalVersion,
  createToken,
} from "./fixtures";
import { expectPgError, hex64, PgError, pool, resetDatabase, uuid } from "./helpers";

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("access tokens", () => {
  it("requires the target to match the purpose (#11)", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const req = await createDocumentRequest(b);
    await expectPgError(createToken("SIGN", { documentRequestId: req.id }), PgError.check);
    await expectPgError(createToken("UPLOAD", { signatureRequestId: sig.id }), PgError.check);
    await expectPgError(
      createToken("SIGN", { signatureRequestId: sig.id, documentRequestId: req.id }),
      PgError.check,
    );
    await expectPgError(
      createToken("SIGNED_COPY_DOWNLOAD", { documentRequestId: req.id }),
      PgError.check,
    );
  });

  it("allows one live link per request, and a new one after revoking the old (#12)", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const req = await createDocumentRequest(b);

    const first = await createToken("SIGN", { signatureRequestId: sig.id });
    await expectPgError(createToken("SIGN", { signatureRequestId: sig.id }), PgError.unique);
    // A download grant is not a "live link" and can coexist.
    await expect(
      createToken("SIGNED_COPY_DOWNLOAD", { signatureRequestId: sig.id }),
    ).resolves.toBeDefined();
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [first.id]);
    await expect(createToken("SIGN", { signatureRequestId: sig.id })).resolves.toBeDefined();

    const upload = await createToken("UPLOAD", { documentRequestId: req.id });
    await expectPgError(createToken("UPLOAD", { documentRequestId: req.id }), PgError.unique);
    await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [upload.id]);
    await expect(createToken("UPLOAD", { documentRequestId: req.id })).resolves.toBeDefined();
  });
});

describe("email outbox (#18, #20)", () => {
  const insertEmail = (fields: Record<string, unknown>) => {
    const columns = {
      id: uuid(),
      template: "SIGNATURE_INVITATION",
      to_email: "a.finch@northstar.example",
      subject: "Please sign",
      body_html: "<p>{{link}}</p>",
      body_text: "{{link}}",
      ...fields,
    };
    const names = Object.keys(columns);
    return pool.query(
      `INSERT INTO email_outbox (${names.join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`,
      Object.values(columns),
    );
  };

  it("links only to SIGN or UPLOAD tokens with the purpose recorded", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const sign = await createToken("SIGN", { signatureRequestId: sig.id });
    const grant = await createToken("SIGNED_COPY_DOWNLOAD", { signatureRequestId: sig.id });

    await expect(
      insertEmail({ access_token_id: sign.id, access_token_purpose: "SIGN" }),
    ).resolves.toBeDefined();
    // Wrong recorded purpose for the token → composite FK fails.
    await expectPgError(
      insertEmail({ access_token_id: sign.id, access_token_purpose: "UPLOAD" }),
      PgError.foreignKey,
    );
    // A download grant can never be emailed.
    await expectPgError(
      insertEmail({ access_token_id: grant.id, access_token_purpose: "SIGNED_COPY_DOWNLOAD" }),
      PgError.check,
    );
    // Half-specified composite reference.
    await expectPgError(insertEmail({ access_token_id: sign.id }), PgError.check);
  });

  it("requires a token reference and key version for any ciphertext", async () => {
    await expectPgError(insertEmail({ token_ciphertext: Buffer.from("x") }), PgError.check);
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const sign = await createToken("SIGN", { signatureRequestId: sig.id });
    await expectPgError(
      insertEmail({
        access_token_id: sign.id,
        access_token_purpose: "SIGN",
        token_ciphertext: Buffer.from("x"),
      }),
      PgError.check,
    );
    await expect(
      insertEmail({
        access_token_id: sign.id,
        access_token_purpose: "SIGN",
        token_ciphertext: Buffer.from("x"),
        encryption_key_version: 1,
      }),
    ).resolves.toBeDefined();
  });

  it("requires sent_at for SENT emails", async () => {
    await expectPgError(insertEmail({ status: "SENT" }), PgError.check);
  });
});

describe("token hash format", () => {
  it("stores only lowercase sha256 hashes", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    await expectPgError(
      pool.query(
        `INSERT INTO access_tokens (id, token_hash, purpose, signature_request_id, expires_at)
         VALUES ($1, $2, 'SIGN', $3, now() + interval '1 day')`,
        [uuid(), "plain-token-not-a-hash".padEnd(64, "x"), sig.id],
      ),
      PgError.check,
    );
    expect(hex64("abc")).toHaveLength(64);
  });
});

describe("M-3: access tokens are immutable and revocation/consumption are one-way", () => {
  it("rejects changing the hash, purpose, target or expiry of a token", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const other = await createDocumentRequest(b);
    const token = await createToken("SIGN", { signatureRequestId: sig.id });
    for (const set of [
      `token_hash = '${hex64("ff")}'`,
      `purpose = 'SIGNED_COPY_DOWNLOAD'`,
      `signature_request_id = NULL, document_request_id = '${other.id}'`,
      `expires_at = expires_at + interval '1 day'`,
    ]) {
      await expectPgError(
        pool.query(`UPDATE access_tokens SET ${set} WHERE id = $1`, [token.id]),
        PgError.restrict,
        /immutable/,
      );
    }
  });

  it("makes revocation and consumption permanent, and forbids deletion", async () => {
    const b = await createBaseline();
    const sig = await createClientSignatureRequest(b);
    const req = await createDocumentRequest(b);
    const sign = await createToken("SIGN", { signatureRequestId: sig.id });
    const upload = await createToken("UPLOAD", { documentRequestId: req.id });
    await pool.query(`UPDATE access_tokens SET revoked_at = now() WHERE id = $1`, [sign.id]);
    await pool.query(`UPDATE access_tokens SET consumed_at = now() WHERE id = $1`, [upload.id]);
    await expectPgError(
      pool.query(`UPDATE access_tokens SET revoked_at = NULL WHERE id = $1`, [sign.id]),
      PgError.restrict,
      /revocation is permanent/,
    );
    await expectPgError(
      pool.query(`UPDATE access_tokens SET consumed_at = NULL WHERE id = $1`, [upload.id]),
      PgError.restrict,
      /consumption is permanent/,
    );
    await expectPgError(
      pool.query(`DELETE FROM access_tokens WHERE id = $1`, [sign.id]),
      PgError.restrict,
      /cannot be deleted/,
    );
    // last_used_at remains writable (bookkeeping only).
    await expect(
      pool.query(`UPDATE access_tokens SET last_used_at = now() WHERE id = $1`, [sign.id]),
    ).resolves.toBeDefined();
  });
});

describe("L-2: outbox attachments stay within the matter", () => {
  const insertWithAttachment = (matterId: string | null, versionId: string) =>
    pool.query(
      `INSERT INTO email_outbox (id, matter_id, template, to_email, subject, body_html, body_text,
         attachment_version_id)
       VALUES ($1, $2, 'SIGNED_COPY', 'a.finch@northstar.example', 'Signed copy', '<p>x</p>', 'x', $3)`,
      [uuid(), matterId, versionId],
    );

  it("rejects an attachment from another matter, or without a matter", async () => {
    const b = await createBaseline();
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    const otherDoc = await createDocument(otherMatter.id);
    const otherVersion = await createOriginalVersion(otherMatter.id, otherDoc.id, b.admin.id);
    await expect(insertWithAttachment(b.matter.id, b.version.id)).resolves.toBeDefined();
    await expectPgError(
      insertWithAttachment(b.matter.id, otherVersion.id),
      PgError.foreignKey,
      /matter_id_attachment_version_id/,
    );
    await expectPgError(
      insertWithAttachment(null, b.version.id),
      PgError.check,
      /attachment_has_matter/,
    );
  });
});
