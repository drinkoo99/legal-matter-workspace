import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as versionUrlRoute } from "@/app/api/matters/[id]/documents/[documentId]/versions/[versionId]/url/route";
import { GET as documentRoute } from "@/app/api/matters/[id]/documents/[documentId]/route";
import { POST as archiveRoute } from "@/app/api/matters/[id]/archive/route";
import { POST as requestActionRoute } from "@/app/api/matters/[id]/requests/[requestId]/[action]/route";
import { POST as createRequestRoute } from "@/app/api/matters/[id]/requests/route";
import { POST as restoreRoute } from "@/app/api/matters/[id]/restore/route";
import { POST as signatureActionRoute } from "@/app/api/matters/[id]/signatures/[signatureId]/[action]/route";
import {
  GET as listSignaturesRoute,
  POST as createSignatureRoute,
} from "@/app/api/matters/[id]/signatures/route";
import { GET as signDocument } from "@/app/api/public/sign/[token]/document/route";
import { GET as signView } from "@/app/api/public/sign/[token]/route";
import { POST as signRoute } from "@/app/api/public/sign/[token]/sign/route";
import { POST as signStart } from "@/app/api/public/sign/[token]/start/route";
import { POST as uploadFinalize } from "@/app/api/public/upload/[token]/uploads/[uploadId]/finalize/route";
import { POST as uploadTicket } from "@/app/api/public/upload/[token]/uploads/route";
import { GET as uploadView } from "@/app/api/public/upload/[token]/route";
import { PUT as localPut } from "@/app/api/storage/local/route";
import { makePdf } from "../support/pdf";
import { makePng, pngDataUrl } from "../support/png";
import { activityOf, call, login, ORIGIN, seedAdmin } from "./api";
import { pool, resetDatabase } from "./helpers";
import { latestLinkToken } from "./links";
import { apiCreateClient, apiCreateMatter, apiUploadDocument } from "./workspace-fixtures";

/**
 * An archived matter is read-only for everyone: archiving revokes its client links, and every
 * client action re-checks the matter itself, so an old email or a direct API call cannot change
 * it. History stays intact and visible to the firm.
 */

let cookie: string;
let matterId: string;
let otherMatterId: string;
let doc: { id: string; current: { id: string; sha256: string } };

const field = { page: 1, x: 0.55, y: 0.8, width: 0.35, height: 0.1 };
const signature = {
  fullName: "Alistair Finch",
  method: "DRAWN",
  image: pngDataUrl(makePng()),
  consent: true,
};

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
  const client = await apiCreateClient(cookie);
  matterId = (await apiCreateMatter(cookie, client.id)).id;
  otherMatterId = (await apiCreateMatter(cookie, client.id, { title: "Other" })).id;
  doc = await apiUploadDocument(cookie, matterId, await makePdf(2, "lease"));
});
afterAll(() => pool.end());

// ───────── helpers ─────────

const archive = (id = matterId) => call(archiveRoute, "POST", "/x", { cookie, params: { id } });
const restore = (id = matterId) => call(restoreRoute, "POST", "/x", { cookie, params: { id } });
/** Archives behind the application's back: the client paths must still refuse on their own. */
const archiveDirectly = (id = matterId) =>
  pool.query(`UPDATE matters SET archived_at = now() WHERE id = $1`, [id]);

async function openRequest(matter = matterId) {
  const created = await call(createRequestRoute, "POST", "/x", {
    cookie,
    params: { id: matter },
    body: { title: "Board resolution", instructions: "", dueOn: "", category: "CORPORATE" },
  });
  expect(created.status).toBe(201);
  const token = await latestLinkToken({ documentRequestId: created.body.id }, "DOCUMENT_REQUEST");
  return { id: created.body.id as string, token };
}

async function openSignature(matter = matterId, document = doc) {
  const created = await call(createSignatureRoute, "POST", "/x", {
    cookie,
    params: { id: matter },
    body: { documentId: document.id, versionId: document.current.id, field },
  });
  expect(created.status).toBe(201);
  const token = await latestLinkToken(
    { signatureRequestId: created.body.id },
    "SIGNATURE_INVITATION",
  );
  return { id: created.body.id as string, token };
}

const ticket = async (token: string, bytes: Uint8Array) =>
  call(uploadTicket, "POST", "/x", {
    params: { token },
    body: { fileName: "resolution.pdf", sizeBytes: bytes.length, contentType: "application/pdf" },
  });

async function putBytes(uploadUrl: string, bytes: Uint8Array) {
  await localPut(new Request(`${ORIGIN}${uploadUrl}`, { method: "PUT", body: Buffer.from(bytes) }));
}

const finalize = (token: string, uploadId: string) =>
  call(uploadFinalize, "POST", "/x", { params: { token, uploadId } });

async function clientUploads(token: string, bytes: Uint8Array) {
  const t = await ticket(token, bytes);
  if (t.status !== 201) return t;
  await putBytes(t.body.uploadUrl, bytes);
  return finalize(token, t.body.uploadId);
}

const sign = (token: string) =>
  call(signRoute, "POST", "/x", {
    params: { token },
    body: signature,
    headers: { "x-forwarded-for": "203.0.113.7", "user-agent": "Archive test" },
  });

const liveLinks = async (matter = matterId) =>
  Number(
    (
      await pool.query(
        `SELECT count(*) FROM access_tokens t
           LEFT JOIN document_requests r ON r.id = t.document_request_id
           LEFT JOIN signature_requests s ON s.id = t.signature_request_id
          WHERE coalesce(r.matter_id, s.matter_id) = $1
            AND t.revoked_at IS NULL AND t.consumed_at IS NULL`,
        [matter],
      )
    ).rows[0].count,
  );

const requestStatus = async (id: string) =>
  (await pool.query(`SELECT status FROM document_requests WHERE id = $1`, [id])).rows[0].status;
const signatureStatus = async (id: string) =>
  (await pool.query(`SELECT status FROM signature_requests WHERE id = $1`, [id])).rows[0].status;
const versionCount = async (documentId: string) =>
  Number(
    (
      await pool.query(`SELECT count(*) FROM document_versions WHERE document_id = $1`, [
        documentId,
      ])
    ).rows[0].count,
  );

// ───────── tests ─────────

describe("archiving a matter", () => {
  it("revokes its outstanding upload and signing links, and only those", async () => {
    const upload = await openRequest();
    const signing = await openSignature();
    const elsewhere = await openRequest(otherMatterId);
    expect(await liveLinks()).toBe(2);

    expect((await archive()).status).toBe(200);
    expect(await liveLinks()).toBe(0);
    expect(await liveLinks(otherMatterId)).toBe(1);
    expect(
      (await call(uploadView, "GET", "/x", { params: { token: elsewhere.token } })).body.state,
    ).toBe("open");

    // The records themselves are kept as they were.
    expect(await requestStatus(upload.id)).toBe("REQUESTED");
    expect(await signatureStatus(signing.id)).toBe("SENT");
    const archived = (await activityOf(matterId)).find((e) => e.type === "MATTER_ARCHIVED");
    expect(archived?.metadata).toMatchObject({ revokedLinks: 2 });
  });

  it("turns an old upload link into a closed page and refuses uploads through it", async () => {
    const { id, token } = await openRequest();
    await archive();
    const page = await call(uploadView, "GET", "/x", { params: { token } });
    expect(page.status).toBe(200);
    expect(page.body.state).toBe("revoked");
    const attempt = await clientUploads(token, await makePdf(1, "late"));
    expect(attempt.status).toBe(410);
    expect(await requestStatus(id)).toBe("REQUESTED");
  });

  it("turns an old signing link into a closed page: no Viewed, no Started, no signature, no file", async () => {
    const { id, token } = await openSignature();
    await archive();
    const page = await call(signView, "GET", "/x", { params: { token } });
    expect(page.body.state).toBe("revoked");
    expect(await signatureStatus(id)).toBe("SENT"); // opening did not record a view
    expect((await call(signStart, "POST", "/x", { params: { token } })).status).toBe(410);
    expect((await call(signDocument, "GET", "/x", { params: { token } })).status).toBe(410);
    expect((await sign(token)).status).toBe(410);
    expect(await signatureStatus(id)).toBe("SENT");
    expect(await versionCount(doc.id)).toBe(1);
  });

  it("refuses to finalise an upload that was started before the matter was archived", async () => {
    const { id, token } = await openRequest();
    const bytes = await makePdf(1, "in flight");
    const t = await ticket(token, bytes);
    expect(t.status).toBe(201);
    await putBytes(t.body.uploadUrl, bytes);
    await archive();
    const done = await finalize(token, t.body.uploadId);
    expect(done.status).toBe(410);
    expect(await requestStatus(id)).toBe("REQUESTED");
    const versions = await pool.query(
      `SELECT count(*) FROM document_versions WHERE document_request_id = $1`,
      [id],
    );
    expect(Number(versions.rows[0].count)).toBe(0);
  });

  it("refuses a signature from a client who had already opened and started signing", async () => {
    const { id, token } = await openSignature();
    await call(signView, "GET", "/x", { params: { token } });
    await call(signStart, "POST", "/x", { params: { token } });
    expect(await signatureStatus(id)).toBe("STARTED");
    await archive();
    expect((await sign(token)).status).toBe(410);
    expect(await signatureStatus(id)).toBe("STARTED");
    expect(await versionCount(doc.id)).toBe(1);
  });
});

describe("client actions check the matter themselves", () => {
  // Adversarial: the matter is archived without the application revoking anything, so the links
  // are still live in access_tokens. Every client path must still refuse.
  it("refuses uploads on an archived matter even with a live link", async () => {
    const { id, token } = await openRequest();
    await archiveDirectly();
    expect(await liveLinks()).toBe(1);
    expect((await call(uploadView, "GET", "/x", { params: { token } })).body.state).toBe("revoked");
    expect((await ticket(token, await makePdf(1, "x"))).status).toBe(410);
    expect(await requestStatus(id)).toBe("REQUESTED");
  });

  it("refuses an in-flight upload whose matter was archived before finalising", async () => {
    const { token } = await openRequest();
    const bytes = await makePdf(1, "race");
    const t = await ticket(token, bytes);
    await putBytes(t.body.uploadUrl, bytes);
    await archiveDirectly();
    expect((await finalize(token, t.body.uploadId)).status).toBe(410);
  });

  it("refuses viewing, starting and signing on an archived matter even with a live link", async () => {
    const { id, token } = await openSignature();
    await archiveDirectly();
    expect((await call(signView, "GET", "/x", { params: { token } })).body.state).toBe("revoked");
    expect(await signatureStatus(id)).toBe("SENT");
    expect((await call(signStart, "POST", "/x", { params: { token } })).status).toBe(410);
    expect((await sign(token)).status).toBe(410);
    expect(await versionCount(doc.id)).toBe(1);
  });
});

describe("the firm cannot issue links on an archived matter", () => {
  it("refuses review, reissue, reminder and cancellation of requests", async () => {
    const { id } = await openRequest();
    await archive();
    for (const action of ["reissue", "remind", "cancel", "accept"]) {
      const result = await call(requestActionRoute, "POST", "/x", {
        cookie,
        params: { id: matterId, requestId: id, action },
        body: {},
      });
      expect(result.status, action).toBe(409);
      expect(result.body.error.message).toMatch(/archived/);
    }
    expect(await liveLinks()).toBe(0);
  });

  it("refuses resend, reminder and revocation of signature requests", async () => {
    const { id } = await openSignature();
    await archive();
    for (const action of ["resend", "remind", "revoke"]) {
      const result = await call(signatureActionRoute, "POST", "/x", {
        cookie,
        params: { id: matterId, signatureId: id, action },
      });
      expect(result.status, action).toBe(409);
    }
    expect(await liveLinks()).toBe(0);
    expect(await signatureStatus(id)).toBe("SENT");
  });
});

describe("history and restoring", () => {
  it("keeps signed records and documents readable by the firm after archiving", async () => {
    const { id, token } = await openSignature();
    expect((await sign(token)).status).toBe(200);
    await archive();

    const list = await call(listSignaturesRoute, "GET", "/x", { cookie, params: { id: matterId } });
    expect(list.status).toBe(200);
    const signed = list.body.items.find((s: { id: string }) => s.id === id);
    expect(signed).toMatchObject({ status: "SIGNED" });
    expect(signed.evidence.signedSha256).toMatch(/^[0-9a-f]{64}$/);

    const detail = await call(documentRoute, "GET", "/x", {
      cookie,
      params: { id: matterId, documentId: doc.id },
    });
    expect(detail.status).toBe(200);
    expect(detail.body.versions.map((v: { kind: string }) => v.kind)).toEqual([
      "SIGNED",
      "ORIGINAL",
    ]);
    for (const version of detail.body.versions) {
      const url = await call(versionUrlRoute, "GET", "/x", {
        cookie,
        params: { id: matterId, documentId: doc.id, versionId: version.id },
      });
      expect(url.status).toBe(200);
    }
  });

  it("does not revive old links on restore; a new link then works normally", async () => {
    const { id, token } = await openRequest();
    await archive();
    expect((await restore()).status).toBe(200);
    expect((await call(uploadView, "GET", "/x", { params: { token } })).body.state).toBe("revoked");
    expect((await clientUploads(token, await makePdf(1, "old link"))).status).toBe(410);

    const reissued = await call(requestActionRoute, "POST", "/x", {
      cookie,
      params: { id: matterId, requestId: id, action: "reissue" },
      body: {},
    });
    expect(reissued.status).toBe(200);
    const fresh = await latestLinkToken({ documentRequestId: id }, "DOCUMENT_REQUEST");
    expect(fresh).not.toBe(token);
    const uploaded = await clientUploads(fresh, await makePdf(1, "after restore"));
    expect(uploaded.status).toBe(200);
    expect(await requestStatus(id)).toBe("NEEDS_REVIEW");
  });

  it("leaves active matters working end to end", async () => {
    const upload = await openRequest(otherMatterId);
    const signing = await openSignature();
    await archive(otherMatterId);
    // matterId is still active: its signing link works all the way to a signed copy.
    expect((await sign(signing.token)).status).toBe(200);
    expect(await signatureStatus(signing.id)).toBe("SIGNED");
    expect(await versionCount(doc.id)).toBe(2);
    // and the archived one refuses.
    expect((await clientUploads(upload.token, await makePdf(1, "x"))).status).toBe(410);
  });
});
