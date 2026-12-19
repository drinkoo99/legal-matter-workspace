import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as archiveMatterRoute } from "@/app/api/matters/[id]/archive/route";
import { POST as archiveRoute } from "@/app/api/matters/[id]/documents/[documentId]/archive/route";
import { POST as restoreRoute } from "@/app/api/matters/[id]/documents/[documentId]/restore/route";
import {
  GET as documentRoute,
  PATCH as updateRoute,
} from "@/app/api/matters/[id]/documents/[documentId]/route";
import { GET as listRoute } from "@/app/api/matters/[id]/documents/route";
import { POST as uploadRoute } from "@/app/api/matters/[id]/documents/uploads/route";
import { POST as signatureAction } from "@/app/api/matters/[id]/signatures/[signatureId]/[action]/route";
import { POST as requestSignatureRoute } from "@/app/api/matters/[id]/signatures/route";
import { GET as indexRoute } from "@/app/api/documents/route";
import { makePdf } from "../support/pdf";
import { activityOf, call, login, seedAdmin } from "./api";
import { pool, resetDatabase } from "./helpers";
import { apiCreateClient, apiCreateMatter, apiUploadDocument } from "./workspace-fixtures";

let cookie: string;
let matterId: string;
let otherMatterId: string;
let doc: Awaited<ReturnType<typeof apiUploadDocument>>;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
  const client = await apiCreateClient(cookie);
  matterId = (await apiCreateMatter(cookie, client.id)).id;
  otherMatterId = (await apiCreateMatter(cookie, client.id, { title: "Other" })).id;
  doc = await apiUploadDocument(cookie, matterId, await makePdf(), "Lease draft");
});
afterAll(() => pool.end());

const params = (documentId = doc.id, id = matterId) => ({ id, documentId });
const update = (body: Record<string, unknown>, p = params(), withCookie = true) =>
  call(updateRoute, "PATCH", "/x", { cookie: withCookie ? cookie : undefined, params: p, body });
const archive = (p = params()) => call(archiveRoute, "POST", "/x", { cookie, params: p });
const restore = (p = params()) => call(restoreRoute, "POST", "/x", { cookie, params: p });
const listed = async (archived = false) =>
  (
    await call(listRoute, "GET", `/api/x${archived ? "?archived=true" : ""}`, {
      cookie,
      params: { id: matterId },
    })
  ).body.items.map((d: { title: string }) => d.title);

describe("organising documents", () => {
  it("renames and re-categorises without touching the versions, and audits the change", async () => {
    const before = await pool.query("SELECT id, sha256, storage_key FROM document_versions");
    const result = await update({ title: "  Lease — signed draft  ", category: "CORPORATE" });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ title: "Lease — signed draft", category: "CORPORATE" });
    expect(
      (await pool.query("SELECT id, sha256, storage_key FROM document_versions")).rows,
    ).toEqual(before.rows);
    const events = (await activityOf(matterId)).filter((e) => e.type === "DOCUMENT_UPDATED");
    expect(events).toHaveLength(1);
    expect(events[0].metadata).toMatchObject({
      title: "Lease — signed draft",
      previousTitle: "Lease draft",
      category: "CORPORATE",
      previousCategory: "LEASE",
    });
    // Saving the same details again is a no-op: no second audit event.
    await update({ title: "Lease — signed draft", category: "CORPORATE" });
    expect((await activityOf(matterId)).filter((e) => e.type === "DOCUMENT_UPDATED")).toHaveLength(
      1,
    );
  });

  it("validates input, requires a session and keeps documents inside their matter", async () => {
    expect((await update({ title: "   ", category: "LEASE" })).status).toBe(422);
    expect((await update({ title: "x".repeat(201), category: "LEASE" })).status).toBe(422);
    expect((await update({ title: "Ok", category: "MEMO" })).status).toBe(422);
    expect((await update({ title: "Ok", category: "LEASE" }, params(), false)).status).toBe(401);
    expect(
      (await update({ title: "Ok", category: "LEASE" }, params(doc.id, otherMatterId))).status,
    ).toBe(404);
    expect((await archive(params(doc.id, otherMatterId))).status).toBe(404);
    expect((await restore(params("not-a-uuid"))).status).toBe(404);
  });

  it("archives and restores: hidden from the library and index, versions kept, edits blocked", async () => {
    const archived = await archive();
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).toEqual(expect.any(String));
    expect(await listed()).toEqual([]);
    expect(await listed(true)).toEqual(["Lease draft"]);
    expect((await call(indexRoute, "GET", "/api/documents", { cookie })).body.items).toEqual([]);
    // Still readable (history), but no edits, new versions or signatures.
    expect((await call(documentRoute, "GET", "/x", { cookie, params: params() })).status).toBe(200);
    expect((await update({ title: "New", category: "LEASE" })).status).toBe(409);
    const ticket = await call(uploadRoute, "POST", "/x", {
      cookie,
      params: { id: matterId },
      body: {
        fileName: "v2.pdf",
        sizeBytes: 1000,
        contentType: "application/pdf",
        documentId: doc.id,
      },
    });
    expect(ticket.status).toBe(409);
    const sign = await call(requestSignatureRoute, "POST", "/x", {
      cookie,
      params: { id: matterId },
      body: {
        documentId: doc.id,
        versionId: doc.current.id,
        field: { page: 1, x: 0.5, y: 0.8, width: 0.3, height: 0.1 },
      },
    });
    expect(sign.status).toBe(409);
    // Archiving twice is idempotent; restoring brings it back.
    expect((await archive()).status).toBe(200);
    expect((await restore()).body.archivedAt).toBeNull();
    expect(await listed()).toEqual(["Lease draft"]);
    const types = (await activityOf(matterId)).map((e) => e.type);
    expect(types.filter((t) => t === "DOCUMENT_ARCHIVED")).toHaveLength(1);
    expect(types.filter((t) => t === "DOCUMENT_UPDATED")).toHaveLength(1);
  });

  it("refuses to archive while a signature is in progress, and allows it once revoked", async () => {
    const sent = await call(requestSignatureRoute, "POST", "/x", {
      cookie,
      params: { id: matterId },
      body: {
        documentId: doc.id,
        versionId: doc.current.id,
        field: { page: 1, x: 0.5, y: 0.8, width: 0.3, height: 0.1 },
      },
    });
    expect(sent.status).toBe(201);
    const blocked = await archive();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toMatch(/signature request/i);
    await call(signatureAction, "POST", "/x", {
      cookie,
      params: { id: matterId, signatureId: sent.body.id, action: "revoke" },
    });
    expect((await archive()).status).toBe(200);
  });

  it("is blocked on an archived matter", async () => {
    await call(archiveMatterRoute, "POST", "/x", { cookie, params: { id: matterId } });
    expect((await update({ title: "New", category: "LEASE" })).status).toBe(409);
    expect((await archive()).status).toBe(409);
  });

  it("rejects document_updated events without a document at the database level", async () => {
    const admin = await pool.query("SELECT id FROM admin_users LIMIT 1");
    await expect(
      pool.query(
        `INSERT INTO activity_events (id, matter_id, type, actor_type, actor_admin_id, actor_label)
         VALUES (gen_random_uuid(), $1, 'DOCUMENT_UPDATED', 'ADMIN', $2, 'Eleanor Vance')`,
        [matterId, admin.rows[0].id],
      ),
    ).rejects.toThrow(/activity_events_subject_rules/);
  });
});
