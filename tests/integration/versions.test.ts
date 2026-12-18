import { afterAll, beforeEach, describe, it } from "vitest";
import {
  completeClientSignature,
  createBaseline,
  createClientSignatureRequest,
  createDocument,
  createMatter,
  createClient,
  createOriginalVersion,
  createToken,
  insertSignedVersion,
  viewStartAndClaim,
} from "./fixtures";
import { expectPgError, hex64, inTransaction, PgError, pool, resetDatabase, uuid } from "./helpers";

beforeEach(resetDatabase);
afterAll(() => pool.end());

describe("document versions", () => {
  it("rejects a duplicate version number for the same document (#2)", async () => {
    const b = await createBaseline();
    await expectPgError(
      createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 1),
      PgError.unique,
    );
  });

  it("rejects UPDATE and DELETE of any version (#3)", async () => {
    const b = await createBaseline();
    await expectPgError(
      pool.query(`UPDATE document_versions SET file_name = 'x.pdf' WHERE id = $1`, [b.version.id]),
      PgError.restrict,
    );
    await expectPgError(
      pool.query(`DELETE FROM document_versions WHERE id = $1`, [b.version.id]),
      PgError.restrict,
    );
  });

  it("enforces file facts and kind rules (#4)", async () => {
    const b = await createBaseline();
    let nextVersion = 10;
    const insertWith = async (column?: string, value?: string) => {
      const id = uuid();
      const values: Record<string, string> = {
        mime_type: "'application/pdf'",
        size_bytes: "10",
        sha256: `'${hex64("2")}'`,
        page_count: "1",
        kind: "'ORIGINAL'",
        uploaded_by_type: "'ADMIN'",
        uploaded_by_admin_id: `'${b.admin.id}'`,
        parent_version_id: "NULL",
        document_request_id: "NULL",
      };
      if (column) values[column] = value!;
      const cols = Object.keys(values);
      nextVersion += 1;
      return pool.query(
        `INSERT INTO document_versions (id, matter_id, document_id, version_number, storage_key, file_name,
           ${cols.join(", ")})
         VALUES ('${id}', '${b.matter.id}', '${b.document.id}', ${nextVersion},
           'versions/${id}.pdf', 'a.pdf', ${cols.map((c) => values[c]).join(", ")})`,
      );
    };
    await insertWith(); // the valid row is accepted
    await expectPgError(insertWith("mime_type", "'image/png'"), PgError.check);
    await expectPgError(insertWith("size_bytes", "0"), PgError.check);
    await expectPgError(insertWith("page_count", "0"), PgError.check);
    await expectPgError(insertWith("sha256", "'NOT-HEX'"), PgError.check);
    await expectPgError(insertWith("uploaded_by_admin_id", "NULL"), PgError.check); // ORIGINAL needs an admin
    await expectPgError(insertWith("kind", "'CLIENT_UPLOAD'"), PgError.check); // needs request + CLIENT uploader
    await expectPgError(insertWith("kind", "'SIGNED'"), PgError.check); // needs parent + SYSTEM uploader
  });

  it("protects a signed version against update, delete, detachment and matter changes (#40)", async () => {
    const b = await createBaseline();
    const req = await createClientSignatureRequest(b);
    const token = await createToken("SIGN", { signatureRequestId: req.id });
    await viewStartAndClaim(req.id);
    const signed = await inTransaction((c) => completeClientSignature(b, req.id, token.id, c));

    await expectPgError(
      pool.query(`UPDATE document_versions SET parent_version_id = NULL WHERE id = $1`, [
        signed.id,
      ]),
      PgError.restrict,
    );
    await expectPgError(
      pool.query(`DELETE FROM document_versions WHERE id = $1`, [signed.id]),
      PgError.restrict,
    );
    // Detach or re-point from the signature request: the SIGNED request row is frozen.
    await expectPgError(
      pool.query(`UPDATE signature_requests SET signed_version_id = NULL WHERE id = $1`, [req.id]),
      PgError.restrict,
    );
    // A second request cannot be pointed at the same output: outside the SIGNED transition the
    // guard refuses any evidence/output change (the unique index itself is tested separately in
    // signatures.test.ts with triggers bypassed).
    const other = await createOriginalVersion(b.matter.id, b.document.id, b.admin.id, 3);
    await expectPgError(
      inTransaction(async (c) => {
        const r2 = await createClientSignatureRequest(b, c, other.id);
        await c.query(`UPDATE signature_requests SET signed_version_id = $2 WHERE id = $1`, [
          r2.id,
          signed.id,
        ]);
      }),
      PgError.restrict,
      /evidence is written only/,
    );
    // Moving the document to another matter is blocked by the composite foreign keys.
    const otherMatter = await createMatter(b.admin.id, (await createClient()).id);
    await expectPgError(
      pool.query(`UPDATE documents SET matter_id = $2 WHERE id = $1`, [
        b.document.id,
        otherMatter.id,
      ]),
      PgError.foreignKey,
    );
  });

  it("requires every SIGNED version to be the output of a signature request, checked at commit (#23)", async () => {
    const b = await createBaseline();
    await expectPgError(
      inTransaction((c) => insertSignedVersion(b.matter.id, b.document.id, b.version.id, 2, c)),
      PgError.foreignKey,
      /not the output of any signature request/,
    );
  });

  it("rejects a version whose matter differs from its document's matter (#1)", async () => {
    const b = await createBaseline();
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    await expectPgError(
      createOriginalVersion(otherMatter.id, b.document.id, b.admin.id, 2),
      PgError.foreignKey,
      /matter_id_document_id/,
    );
  });
});

describe("other format and date rules", () => {
  it("rejects a malformed matter reference", async () => {
    const b = await createBaseline();
    await expectPgError(
      pool.query(
        `INSERT INTO matters (id, reference, title, practice_area, opened_on, client_id, created_by_id, updated_at)
         VALUES ($1, 'CASE-14', 'x', 'y', '2026-12-01', $2, $3, now())`,
        [uuid(), b.client.id, b.admin.id],
      ),
      PgError.check,
      /matters_reference_format/,
    );
  });

  it("rejects an admin session that expires before it was created", async () => {
    const b = await createBaseline();
    await expectPgError(
      pool.query(
        `INSERT INTO admin_sessions (id, token_hash, admin_user_id, created_at, idle_expires_at, expires_at)
         VALUES ($1, $2, $3, now(), now() - interval '1 minute', now() + interval '1 hour')`,
        [uuid(), hex64(uuid()), b.admin.id],
      ),
      PgError.check,
      /admin_sessions_expiry_order/,
    );
  });

  it("keeps a signed copy's parent within the same document", async () => {
    const b = await createBaseline();
    const doc2 = await createDocument(b.matter.id);
    await expectPgError(
      inTransaction((c) => insertSignedVersion(b.matter.id, doc2.id, b.version.id, 1, c)),
      PgError.foreignKey,
    );
  });
});
