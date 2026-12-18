import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as archiveMatterRoute } from "@/app/api/matters/[id]/archive/route";
import { GET as documentRoute } from "@/app/api/matters/[id]/documents/[documentId]/route";
import { GET as urlRoute } from "@/app/api/matters/[id]/documents/[documentId]/versions/[versionId]/url/route";
import { GET as listRoute } from "@/app/api/matters/[id]/documents/route";
import { POST as finalizeRoute } from "@/app/api/matters/[id]/documents/uploads/[uploadId]/finalize/route";
import { POST as uploadRoute } from "@/app/api/matters/[id]/documents/uploads/route";
import { GET as localGet, PUT as localPut } from "@/app/api/storage/local/route";
import { getStorage } from "@/server/storage";
import { signGrant } from "@/server/storage/local-token";
import { sha256Hex } from "@/server/pdf/inspect";
import { makeEncryptedPdf, makePdf } from "../support/pdf";
import { activityOf, call, login, ORIGIN, seedAdmin } from "./api";
import { inTransaction, pool, resetDatabase, uuid } from "./helpers";
import { apiCreateClient, apiCreateMatter } from "./workspace-fixtures";

let cookie: string;
let matterId: string;
let otherMatterId: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
  const client = await apiCreateClient(cookie);
  matterId = (await apiCreateMatter(cookie, client.id)).id;
  otherMatterId = (await apiCreateMatter(cookie, client.id, { title: "Other matter" })).id;
});
afterAll(() => pool.end());

const requestUpload = (
  bytes: Uint8Array,
  fields: Record<string, unknown> = {},
  matter = matterId,
) =>
  call(uploadRoute, "POST", "/x", {
    cookie,
    params: { id: matter },
    body: {
      fileName: "Commercial Lease Agreement.pdf",
      sizeBytes: bytes.length,
      contentType: "application/pdf",
      ...fields,
    },
  });

/** What the browser does with the signed URL: PUT the raw file. */
const putFile = (url: string, bytes: Uint8Array) =>
  localPut(new Request(`${ORIGIN}${url}`, { method: "PUT", body: Buffer.from(bytes) }));

const finalize = (uploadId: string, body: Record<string, unknown> = {}, matter = matterId) =>
  call(finalizeRoute, "POST", "/x", { cookie, params: { id: matter, uploadId }, body });

/** The complete browser flow; returns the finalise result. */
async function upload(bytes: Uint8Array, fields: Record<string, unknown> = {}) {
  const { documentId, ...rest } = fields;
  const ticket = await requestUpload(bytes, documentId ? { documentId } : {});
  expect(ticket.status).toBe(201);
  expect((await putFile(ticket.body.uploadUrl, bytes)).status).toBe(200);
  return finalize(ticket.body.uploadId, documentId ? rest : { category: "LEASE", ...rest });
}

const sessionOf = async (uploadId: string) =>
  (
    await pool.query<{ status: string; rejection_reason: string | null; staging_key: string }>(
      `SELECT status, rejection_reason, staging_key FROM upload_sessions WHERE id = $1`,
      [uploadId],
    )
  ).rows[0];

describe("uploading a new document", () => {
  it("validates, stores and records version 1 with its hash, pages and activity", async () => {
    const bytes = await makePdf(3);
    const ticket = await requestUpload(bytes);
    expect(ticket.status).toBe(201);
    expect(ticket.body.uploadUrl).toMatch(/^\/api\/storage\/local\?token=/);
    expect(ticket.body.maxBytes).toBe(2 * 1024 * 1024);
    // Nothing is recorded before the file has been validated.
    expect((await pool.query(`SELECT 1 FROM documents`)).rowCount).toBe(0);

    await putFile(ticket.body.uploadUrl, bytes);
    const result = await finalize(ticket.body.uploadId, { title: "Lease", category: "LEASE" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      title: "Lease",
      category: "LEASE",
      origin: "FIRM",
      versionCount: 1,
      current: {
        versionNumber: 1,
        fileName: "Commercial Lease Agreement.pdf",
        sizeBytes: bytes.length,
        pageCount: 3,
        sha256: sha256Hex(bytes),
        kind: "ORIGINAL",
        uploadedBy: "Eleanor Vance",
      },
    });

    const { rows } = await pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM document_versions WHERE document_id = $1`,
      [result.body.id],
    );
    expect(rows[0].storage_key).toBe(
      `matters/${matterId}/documents/${result.body.id}/${result.body.current.id}.pdf`,
    );
    const stored = await getStorage().read(rows[0].storage_key);
    expect(sha256Hex(stored!)).toBe(sha256Hex(bytes));

    const session = await sessionOf(ticket.body.uploadId);
    expect(session.status).toBe("FINALIZED");
    expect(await getStorage().read(session.staging_key)).toBeNull(); // staging copy removed

    const events = await activityOf(matterId);
    const uploaded = events.find((e) => e.type === "DOCUMENT_UPLOADED");
    expect(uploaded?.metadata).toEqual({
      title: "Lease",
      versionNumber: 1,
      fileName: "Commercial Lease Agreement.pdf",
    });
  });

  it("names the document after the file when no title is given, and requires a category", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    await putFile(ticket.body.uploadUrl, bytes);
    const missing = await finalize(ticket.body.uploadId, {});
    expect(missing.status).toBe(422);
    expect(missing.body.error.fieldErrors.category).toBeDefined();
    const ok = await finalize(ticket.body.uploadId, { category: "CORPORATE" });
    expect(ok.body.title).toBe("Commercial Lease Agreement");
  });

  it("lists documents of the matter with their current version", async () => {
    await upload(await makePdf(), { title: "First" });
    await upload(await makePdf(), { title: "Second" });
    const list = await call(listRoute, "GET", "/x", { cookie, params: { id: matterId } });
    expect(list.body.items.map((d: { title: string }) => d.title)).toEqual(["Second", "First"]);
    const other = await call(listRoute, "GET", "/x", { cookie, params: { id: otherMatterId } });
    expect(other.body.items).toEqual([]);
  });
});

describe("validation of the actual file", () => {
  const rejectedWith = async (bytes: Uint8Array, message: RegExp) => {
    const ticket = await requestUpload(bytes);
    expect(ticket.status).toBe(201);
    await putFile(ticket.body.uploadUrl, bytes);
    const result = await finalize(ticket.body.uploadId, { category: "OTHER" });
    expect(result.status).toBe(422);
    expect(result.body.error.message).toMatch(message);
    const session = await sessionOf(ticket.body.uploadId);
    expect(session.status).toBe("REJECTED");
    expect(await getStorage().read(session.staging_key)).toBeNull();
    expect((await pool.query(`SELECT 1 FROM documents`)).rowCount).toBe(0);
    expect((await pool.query(`SELECT 1 FROM document_versions`)).rowCount).toBe(0);
    // A rejected upload stays rejected.
    expect((await finalize(ticket.body.uploadId, { category: "OTHER" })).status).toBe(422);
  };

  it("rejects a file that only claims to be a PDF", async () => {
    await rejectedWith(
      new TextEncoder().encode("Just some text pretending to be a PDF"),
      /not a PDF/,
    );
  });

  it("rejects a damaged PDF", async () => {
    await rejectedWith(new TextEncoder().encode("%PDF-1.7\n%garbage without objects"), /damaged/);
  });

  it("rejects a password-protected PDF", async () => {
    await rejectedWith(await makeEncryptedPdf(), /Password-protected/);
  });

  it("rejects a file that differs from the one declared", async () => {
    const declared = await makePdf(1);
    const ticket = await requestUpload(declared);
    await putFile(ticket.body.uploadUrl, await makePdf(4));
    const result = await finalize(ticket.body.uploadId, { category: "OTHER" });
    expect(result.status).toBe(422);
    expect(result.body.error.message).toMatch(/does not match/);
  });

  it("rejects finalising before anything was uploaded", async () => {
    const ticket = await requestUpload(await makePdf());
    const result = await finalize(ticket.body.uploadId, { category: "OTHER" });
    expect(result.status).toBe(422);
    expect(result.body.error.message).toMatch(/not uploaded/);
  });

  it("refuses wrong types, names and oversized files before issuing an upload URL", async () => {
    const bytes = await makePdf();
    const wrongType = await requestUpload(bytes, { contentType: "image/png" });
    expect(wrongType.status).toBe(422);
    const wrongName = await requestUpload(bytes, { fileName: "contract.docx" });
    expect(wrongName.status).toBe(422);
    const tooLarge = await requestUpload(bytes, { sizeBytes: 3 * 1024 * 1024 });
    expect(tooLarge.status).toBe(422);
    expect(tooLarge.body.error.message).toMatch(/larger than 2 MB/);
    expect((await pool.query(`SELECT 1 FROM upload_sessions`)).rowCount).toBe(0);
  });

  it("strips path separators and control characters from the file name", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes, { fileName: '../../etc/"lease".pdf' });
    await putFile(ticket.body.uploadUrl, bytes);
    const result = await finalize(ticket.body.uploadId, { category: "OTHER" });
    expect(result.body.current.fileName).toBe(".._.._etc__lease_.pdf");
  });
});

describe("versions", () => {
  it("adds version 2 without touching version 1", async () => {
    const v1Bytes = await makePdf(1, "first");
    const first = (await upload(v1Bytes, { title: "Lease" })).body;
    const v2Bytes = await makePdf(2, "second");
    const second = await upload(v2Bytes, { documentId: first.id });
    expect(second.status).toBe(200);
    expect(second.body.versions.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([
      2, 1,
    ]);
    const [v2, v1] = second.body.versions;
    expect(v2.sha256).toBe(sha256Hex(v2Bytes));
    expect(v1).toEqual(first.current); // the earlier version is unchanged
    expect(
      sha256Hex(
        (await getStorage().read(`matters/${matterId}/documents/${first.id}/${v1.id}.pdf`))!,
      ),
    ).toBe(sha256Hex(v1Bytes));
    const types = (await activityOf(matterId)).map((e) => e.type);
    expect(types.filter((t) => t.startsWith("DOCUMENT_"))).toEqual([
      "DOCUMENT_UPLOADED",
      "DOCUMENT_VERSION_ADDED",
    ]);
  });

  it("gives concurrent uploads of the same document consecutive version numbers", async () => {
    const first = (await upload(await makePdf(), { title: "Lease" })).body;
    const files = await Promise.all([1, 2, 3, 4].map((n) => makePdf(n, `copy ${n}`)));
    const tickets = await Promise.all(
      files.map((bytes) => requestUpload(bytes, { documentId: first.id })),
    );
    await Promise.all(tickets.map((t, i) => putFile(t.body.uploadUrl, files[i])));
    const results = await Promise.all(tickets.map((t) => finalize(t.body.uploadId)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const { rows } = await pool.query<{ version_number: number }>(
      `SELECT version_number FROM document_versions WHERE document_id = $1 ORDER BY 1`,
      [first.id],
    );
    expect(rows.map((r) => r.version_number)).toEqual([1, 2, 3, 4, 5]);
  });

  it("refuses a new version for a document of another matter", async () => {
    const first = (await upload(await makePdf())).body;
    const result = await requestUpload(await makePdf(), { documentId: first.id }, otherMatterId);
    expect(result.status).toBe(404);
  });
});

describe("retries, races and expiry", () => {
  it("returns the same document when finalising twice (no duplicate)", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    await putFile(ticket.body.uploadUrl, bytes);
    const a = await finalize(ticket.body.uploadId, { category: "LEASE" });
    const b = await finalize(ticket.body.uploadId, { category: "LEASE" });
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    expect((await pool.query(`SELECT 1 FROM document_versions`)).rowCount).toBe(1);
  });

  it("lets only one of two simultaneous finalisations proceed", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    await putFile(ticket.body.uploadUrl, bytes);
    const results = await Promise.all([
      finalize(ticket.body.uploadId, { category: "LEASE" }),
      finalize(ticket.body.uploadId, { category: "LEASE" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await pool.query(`SELECT 1 FROM document_versions`)).rowCount).toBe(1);
  });

  it("never reuses a signed upload URL (no overwrite)", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    expect((await putFile(ticket.body.uploadUrl, bytes)).status).toBe(200);
    expect((await putFile(ticket.body.uploadUrl, await makePdf(2))).status).toBe(409);
  });

  it("expires an upload whose window closed: no records, file removed", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    await putFile(ticket.body.uploadUrl, bytes);
    // Simulate the 15-minute window passing (expiry is otherwise immutable).
    await inTransaction(async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query(`UPDATE upload_sessions SET expires_at = now() - interval '1 second'`);
    });
    const result = await finalize(ticket.body.uploadId, { category: "LEASE" });
    expect(result.status).toBe(410);
    const session = await sessionOf(ticket.body.uploadId);
    expect(session.status).toBe("EXPIRED");
    expect(await getStorage().read(session.staging_key)).toBeNull();
    expect((await pool.query(`SELECT 1 FROM documents`)).rowCount).toBe(0);
  });

  it("refuses uploads on an archived matter", async () => {
    await call(archiveMatterRoute, "POST", "/x", { cookie, params: { id: matterId } });
    expect((await requestUpload(await makePdf())).status).toBe(409);
  });

  it("does not finalise an upload through another matter", async () => {
    const bytes = await makePdf();
    const ticket = await requestUpload(bytes);
    await putFile(ticket.body.uploadUrl, bytes);
    const crossed = await finalize(ticket.body.uploadId, { category: "LEASE" }, otherMatterId);
    expect(crossed.status).toBe(404);
    expect((await sessionOf(ticket.body.uploadId)).status).toBe("PENDING");
  });
});

describe("preview and download URLs", () => {
  const urlFor = (doc: string, version: string, disposition = "inline", matter = matterId) =>
    call(urlRoute, "GET", `/x?disposition=${disposition}`, {
      cookie,
      params: { id: matter, documentId: doc, versionId: version },
    });

  it("issues a short-lived URL only for a version of that document and matter", async () => {
    const bytes = await makePdf();
    const document = (await upload(bytes)).body;
    const preview = await urlFor(document.id, document.current.id);
    expect(preview.status).toBe(200);
    expect(new Date(preview.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(60_000);

    const served = await localGet(new Request(`${ORIGIN}${preview.body.url}`));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-disposition")).toMatch(/^inline/);
    expect(sha256Hex(new Uint8Array(await served.arrayBuffer()))).toBe(sha256Hex(bytes));

    const download = await urlFor(document.id, document.current.id, "attachment");
    const file = await localGet(new Request(`${ORIGIN}${download.body.url}`));
    expect(file.headers.get("content-disposition")).toMatch(
      /^attachment; filename="Commercial Lease Agreement.pdf"/,
    );

    expect((await urlFor(document.id, document.current.id, "inline", otherMatterId)).status).toBe(
      404,
    );
    expect((await urlFor(uuid(), document.current.id)).status).toBe(404);
    expect((await urlFor(document.id, uuid())).status).toBe(404);
  });

  it("refuses unauthenticated access to documents and URLs", async () => {
    const document = (await upload(await makePdf())).body;
    const params = { id: matterId, documentId: document.id, versionId: document.current.id };
    expect((await call(listRoute, "GET", "/x", { params: { id: matterId } })).status).toBe(401);
    expect((await call(documentRoute, "GET", "/x", { params })).status).toBe(401);
    expect((await call(urlRoute, "GET", "/x", { params })).status).toBe(401);
    const anonymousUpload = await call(uploadRoute, "POST", "/x", {
      params: { id: matterId },
      body: { fileName: "a.pdf", sizeBytes: 10, contentType: "application/pdf" },
    });
    expect(anonymousUpload.status).toBe(401);
  });

  it("rejects tampered, expired or misused storage tokens", async () => {
    const document = (await upload(await makePdf())).body;
    const { rows } = await pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM document_versions LIMIT 1`,
    );
    const key = rows[0].storage_key;
    const get = (token: string) =>
      localGet(new Request(`${ORIGIN}/api/storage/local?token=${encodeURIComponent(token)}`));
    const valid = signGrant({ key, op: "get", exp: Date.now() + 60_000 });
    expect((await get(valid)).status).toBe(200);
    expect((await get(signGrant({ key, op: "get", exp: Date.now() - 1 }))).status).toBe(403);
    expect((await get(`${valid.slice(0, -2)}xx`)).status).toBe(403);
    // A download grant cannot be used to upload, and vice versa.
    const putWithGet = await localPut(
      new Request(`${ORIGIN}/api/storage/local?token=${encodeURIComponent(valid)}`, {
        method: "PUT",
        body: "x",
      }),
    );
    expect(putWithGet.status).toBe(403);
    expect(document.id).toBeDefined();
  });

  it("returns the full version history of a document", async () => {
    const first = (await upload(await makePdf())).body;
    await upload(await makePdf(2), { documentId: first.id });
    const detail = await call(documentRoute, "GET", "/x", {
      cookie,
      params: { id: matterId, documentId: first.id },
    });
    expect(detail.body.versionCount).toBe(2);
    expect(detail.body.current.versionNumber).toBe(2);
    const crossed = await call(documentRoute, "GET", "/x", {
      cookie,
      params: { id: otherMatterId, documentId: first.id },
    });
    expect(crossed.status).toBe(404);
  });
});
