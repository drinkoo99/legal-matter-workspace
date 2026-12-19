import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as signatureAction } from "@/app/api/matters/[id]/signatures/[signatureId]/[action]/route";
import { POST as adminSignRoute } from "@/app/api/matters/[id]/signatures/admin-sign/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/matters/[id]/signatures/route";
import { GET as publicDocument } from "@/app/api/public/sign/[token]/document/route";
import { GET as publicView } from "@/app/api/public/sign/[token]/route";
import { POST as publicSign } from "@/app/api/public/sign/[token]/sign/route";
import { POST as publicStart } from "@/app/api/public/sign/[token]/start/route";
import { processOutbox } from "@/server/email/outbox";
import type { EmailProvider, OutgoingEmail } from "@/server/email/providers";
import { sha256Hex } from "@/server/pdf/inspect";
import { getDocument } from "@/server/services/documents";
import { getStorage } from "@/server/storage";
import { makePdf } from "../support/pdf";
import { makePng, pngDataUrl } from "../support/png";
import { activityOf, call, login, seedAdmin } from "./api";
import { inTransaction, pool, resetDatabase } from "./helpers";
import { latestLinkToken } from "./links";
import { apiCreateClient, apiCreateMatter, apiUploadDocument } from "./workspace-fixtures";

let cookie: string;
let matterId: string;
let otherMatterId: string;
let doc: { id: string; current: { id: string; sha256: string } };

const field = { page: 1, x: 0.55, y: 0.8, width: 0.35, height: 0.1 };
const signature = (fields: Record<string, unknown> = {}) => ({
  fullName: "Alistair Finch",
  method: "DRAWN",
  image: pngDataUrl(makePng()),
  consent: true,
  ...fields,
});
const HEADERS = { "x-forwarded-for": "203.0.113.7", "user-agent": "Mozilla/5.0 (Signing test)" };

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

const requestSignature = (body: Record<string, unknown> = {}, matter = matterId) =>
  call(createRoute, "POST", "/x", {
    cookie,
    params: { id: matter },
    body: { documentId: doc.id, versionId: doc.current.id, field, ...body },
  });

async function sentRequest() {
  const created = await requestSignature({ message: "Please sign by Friday." });
  expect(created.status).toBe(201);
  const token = await latestLinkToken(
    { signatureRequestId: created.body.id },
    "SIGNATURE_INVITATION",
  );
  return { id: created.body.id as string, token };
}

const view = (token: string) => call(publicView, "GET", "/x", { params: { token } });
const start = (token: string) => call(publicStart, "POST", "/x", { params: { token } });
const sign = (token: string, body = signature()) =>
  call(publicSign, "POST", "/x", { params: { token }, body, headers: HEADERS });
const action = (id: string, name: string, matter = matterId) =>
  call(signatureAction, "POST", "/x", {
    cookie,
    params: { id: matter, signatureId: id, action: name },
  });

const requestRow = async (id: string) =>
  (await pool.query(`SELECT * FROM signature_requests WHERE id = $1`, [id])).rows[0];

describe("requesting a signature", () => {
  it("creates a SENT request with a field, a link and an invitation", async () => {
    const { id } = await sentRequest();
    const row = await requestRow(id);
    expect(row).toMatchObject({
      status: "SENT",
      signer_type: "CLIENT",
      signer_name: "Alistair Finch",
      field_page: 1,
      source_sha256: doc.current.sha256,
    });
    expect((await activityOf(matterId)).map((e) => e.type)).toContain("SIGNATURE_SENT");
  });

  it("allows one signer per version and validates the field against the PDF", async () => {
    await sentRequest();
    const second = await requestSignature();
    expect(second.status).toBe(409);
    expect(second.body.error.message).toMatch(/already has a signature request/);
    const offPage = await requestSignature({ field: { ...field, page: 5 } });
    expect(offPage.status).toBe(422);
    const outside = await requestSignature({ field: { ...field, x: 0.9 } });
    expect(outside.status).toBe(422);
  });

  it("refuses versions of other matters", async () => {
    expect((await requestSignature({}, otherMatterId)).status).toBe(404);
  });
});

describe("the client signs", () => {
  it("records Viewed, Started and Signed with complete evidence and a stamped PDF", async () => {
    const { id, token } = await sentRequest();
    const opened = await view(token);
    expect(opened.body).toMatchObject({ state: "open", status: "VIEWED", pageCount: 2, field });
    expect((await view(token)).body.status).toBe("VIEWED"); // recorded once
    expect((await start(token)).body.status).toBe("STARTED");

    const signed = await sign(token);
    expect(signed.status).toBe(200);
    expect(signed.body.state).toBe("signed");

    const row = await requestRow(id);
    expect(row).toMatchObject({
      status: "SIGNED",
      signature_method: "DRAWN",
      signer_full_name: "Alistair Finch",
      signer_ip: "203.0.113.7",
      signer_user_agent: "Mozilla/5.0 (Signing test)",
      access_token_purpose: "SIGN",
    });
    expect(row.consent_text).toMatch(/electronic signature/);
    expect(row.signature_image_sha256).toMatch(/^[0-9a-f]{64}$/);

    // The signed copy is a new SIGNED version whose parent is the original, and its hash matches
    // the stored bytes. The original is untouched.
    const versions = (
      await pool.query(
        `SELECT id, version_number, kind, parent_version_id, sha256, storage_key, page_count
           FROM document_versions WHERE document_id = $1 ORDER BY version_number`,
        [doc.id],
      )
    ).rows;
    expect(versions.map((v) => v.kind)).toEqual(["ORIGINAL", "SIGNED"]);
    // The library labels the stamped copy as such, not with a generic system name.
    const detail = await getDocument(matterId, doc.id);
    expect(detail.versions.map((v) => v.uploadedBy)).toEqual(["Signed copy", "Eleanor Vance"]);
    const [original, output] = versions;
    expect(output.parent_version_id).toBe(original.id);
    expect(output.id).toBe(row.signed_version_id);
    expect(output.page_count).toBe(3); // + certificate page
    expect(row.signed_sha256).toBe(output.sha256);
    expect(sha256Hex((await getStorage().read(output.storage_key))!)).toBe(output.sha256);
    expect(sha256Hex((await getStorage().read(original.storage_key))!)).toBe(doc.current.sha256);

    const token_ = (
      await pool.query(`SELECT consumed_at FROM access_tokens WHERE id = $1`, [row.access_token_id])
    ).rows[0];
    expect(token_.consumed_at).not.toBeNull();
    const events = await activityOf(matterId);
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(["SIGNATURE_VIEWED", "SIGNATURE_STARTED", "SIGNATURE_SIGNED"]),
    );
    expect(events.find((e) => e.type === "SIGNATURE_SIGNED")).toMatchObject({
      actor_type: "CLIENT",
    });
    // The firm hears about the client opening the link (once) and about the signature.
    const notes = (await pool.query(`SELECT title FROM notifications ORDER BY created_at`)).rows;
    expect(notes.map((n) => n.title)).toEqual([
      expect.stringMatching(/opened “.+” for signature \(MAT-\d{4}-\d{3}\)$/),
      expect.stringMatching(/signed “.+” \(MAT-\d{4}-\d{3}\)$/),
    ]);

    // Signing again is harmless: same state, no second version.
    expect((await sign(token)).body.state).toBe("signed");
    expect((await pool.query(`SELECT 1 FROM document_versions`)).rowCount).toBe(2);

    // The link now serves the signed copy for download.
    const file = await call(publicDocument, "GET", "/x?download=1", { params: { token } });
    expect(file.body.fileName).toMatch(/\(signed\)\.pdf$/);
  });

  it("lets only one of two simultaneous signing attempts succeed", async () => {
    const { token } = await sentRequest();
    await start(token);
    const results = await Promise.all([sign(token), sign(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      (await pool.query(`SELECT 1 FROM document_versions WHERE kind = 'SIGNED'`)).rowCount,
    ).toBe(1);
  });

  it("requires consent and a valid signature image", async () => {
    const { token } = await sentRequest();
    expect((await sign(token, signature({ consent: false }))).status).toBe(422);
    const notPng = signature({
      image: `data:image/png;base64,${Buffer.from("not a png at all").toString("base64")}`,
    });
    expect((await sign(token, notPng)).status).toBe(422);
    expect(
      (await pool.query(`SELECT 1 FROM document_versions WHERE kind = 'SIGNED'`)).rowCount,
    ).toBe(0);
  });

  it("sends the signed copy as an attachment and tells the firm", async () => {
    const { token } = await sentRequest();
    await sign(token);
    const sent: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      name: "console",
      async send(email) {
        sent.push(email);
        return { messageId: email.id };
      },
    };
    await processOutbox({ provider });
    const copy = sent.find((e) => e.subject.startsWith("Signed: Lease") && e.attachments?.length);
    expect(copy?.attachments?.[0].filename).toMatch(/\(signed\)\.pdf$/);
    expect(Buffer.from(copy!.attachments![0].content).subarray(0, 5).toString()).toBe("%PDF-");
    expect(sent.some((e) => e.to === "eleanor.vance@valehart.example")).toBe(true);
  });
});

describe("revoke, resend, remind and expiry", () => {
  it("revokes: the link stops working", async () => {
    const { id, token } = await sentRequest();
    expect((await action(id, "revoke")).body.status).toBe("REVOKED");
    expect((await view(token)).body.state).toBe("revoked");
    expect((await sign(token)).status).toBe(410);
    // A revoked request frees the version for a new request.
    expect((await requestSignature()).status).toBe(201);
  });

  it("resends with a new link and keeps or extends the expiry", async () => {
    const { id, token } = await sentRequest();
    const before = (await requestRow(id)).expires_at as Date;
    await action(id, "resend");
    const newToken = await latestLinkToken({ signatureRequestId: id });
    expect(newToken).not.toBe(token);
    expect((await view(token)).body.state).toBe("revoked");
    expect((await view(newToken)).body.state).toBe("open");
    expect(((await requestRow(id)).expires_at as Date).getTime()).toBeGreaterThanOrEqual(
      before.getTime(),
    );
    expect((await sign(newToken)).status).toBe(200);
  });

  it("reminds with the same link at most once a day", async () => {
    const { id, token } = await sentRequest();
    expect((await action(id, "remind")).status).toBe(200);
    expect(await latestLinkToken({ signatureRequestId: id }, "SIGNATURE_REMINDER")).toBe(token);
    expect((await action(id, "remind")).status).toBe(409);
  });

  it("refuses an expired link", async () => {
    const { token } = await sentRequest();
    await inTransaction(async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query(`UPDATE access_tokens SET expires_at = now() - interval '1 minute'`);
    });
    expect((await view(token)).body.state).toBe("expired");
    expect((await sign(token)).status).toBe(410);
  });

  it("keeps actions inside their matter", async () => {
    const { id } = await sentRequest();
    expect((await action(id, "revoke", otherMatterId)).status).toBe(404);
    expect((await call(listRoute, "GET", "/x", { params: { id: matterId } })).status).toBe(401);
  });
});

describe("the administrator signs", () => {
  const adminSign = (body: Record<string, unknown> = {}, matter = matterId) =>
    call(adminSignRoute, "POST", "/x", {
      cookie,
      params: { id: matter },
      headers: HEADERS,
      body: {
        documentId: doc.id,
        versionId: doc.current.id,
        field,
        signature: signature({ fullName: "Eleanor Vance", method: "TYPED" }),
        ...body,
      },
    });

  it("signs with the current session recorded and a stamped copy", async () => {
    const result = await adminSign();
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ status: "SIGNED", signerType: "ADMIN" });
    expect(result.body.evidence).toMatchObject({ method: "TYPED", fullName: "Eleanor Vance" });
    const row = await requestRow(result.body.id);
    const session = (await pool.query(`SELECT id FROM admin_sessions WHERE revoked_at IS NULL`))
      .rows[0];
    expect(row.admin_session_id).toBe(session.id);
    // One signer per version: no client request on it afterwards.
    expect((await requestSignature()).status).toBe(409);
    expect((await adminSign()).status).toBe(409);
  });

  it("refuses signing a signed copy and other matters' documents", async () => {
    const result = await adminSign();
    const signedVersion = result.body.signedVersion.id;
    expect((await adminSign({ versionId: signedVersion })).status).toBe(409);
    expect((await adminSign({}, otherMatterId)).status).toBe(404);
  });

  it("lists signature requests with their progress", async () => {
    await sentRequest();
    const list = await call(listRoute, "GET", "/x", { cookie, params: { id: matterId } });
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      status: "SENT",
      expired: false,
      signedVersion: null,
    });
  });
});
