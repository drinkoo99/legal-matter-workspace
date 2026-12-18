import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as archiveRoute } from "@/app/api/clients/[id]/archive/route";
import { POST as restoreRoute } from "@/app/api/clients/[id]/restore/route";
import { GET as getRoute, PATCH as updateRoute } from "@/app/api/clients/[id]/route";
import { GET as optionsRoute } from "@/app/api/clients/options/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/clients/route";
import { POST as archiveMatterRoute } from "@/app/api/matters/[id]/archive/route";
import { call, login, seedAdmin } from "./api";
import { pool, resetDatabase, uuid } from "./helpers";
import { apiCreateClient, apiCreateMatter, clientInput } from "./workspace-fixtures";

let cookie: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
});
afterAll(() => pool.end());

describe("clients", () => {
  it("creates a client, normalising optional fields and the email", async () => {
    const result = await call(createRoute, "POST", "/api/clients", {
      cookie,
      body: clientInput({ email: "  A.Finch@Northstar.EXAMPLE ", phone: "", contactTitle: " " }),
    });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      name: "Northstar Properties Ltd.",
      email: "a.finch@northstar.example",
      phone: null,
      contactTitle: null,
      activeMatters: 0,
      archivedAt: null,
      matters: [],
    });
  });

  it("validates input with field-level errors", async () => {
    const result = await call(createRoute, "POST", "/api/clients", {
      cookie,
      body: clientInput({
        name: "",
        email: "not-an-email",
        phone: "call me",
        address: "x".repeat(501),
      }),
    });
    expect(result.status).toBe(422);
    expect(Object.keys(result.body.error.fieldErrors).sort()).toEqual([
      "address",
      "email",
      "name",
      "phone",
    ]);
    expect((await pool.query(`SELECT 1 FROM clients`)).rowCount).toBe(0);
  });

  it("lists, searches, sorts and paginates on the server", async () => {
    for (const name of ["Okoro & Daughters", "Brightwell Studio Ltd.", "Halcyon Foods Ltd."]) {
      await apiCreateClient(cookie, { name, email: `${name.slice(0, 4).toLowerCase()}@x.example` });
    }
    const all = await call(listRoute, "GET", "/api/clients", { cookie });
    expect(all.body.items.map((c: { name: string }) => c.name)).toEqual([
      "Brightwell Studio Ltd.",
      "Halcyon Foods Ltd.",
      "Okoro & Daughters",
    ]);
    const search = await call(listRoute, "GET", "/api/clients?q=HALCY", { cookie });
    expect(search.body.items.map((c: { name: string }) => c.name)).toEqual(["Halcyon Foods Ltd."]);
    const page = await call(listRoute, "GET", "/api/clients?pageSize=2&page=2", { cookie });
    expect(page.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(page.body.items).toHaveLength(1);
    const invalid = await call(listRoute, "GET", "/api/clients?pageSize=1000", { cookie });
    expect(invalid.status).toBe(422);
  });

  it("shows a client's matters and counts only active ones", async () => {
    const client = await apiCreateClient(cookie);
    const kept = await apiCreateMatter(cookie, client.id, { title: "Lease" });
    const archived = await apiCreateMatter(cookie, client.id, { title: "Old matter" });
    await call(archiveMatterRoute, "POST", "/x", { cookie, params: { id: archived.id } });
    const detail = await call(getRoute, "GET", "/x", { cookie, params: { id: client.id } });
    expect(detail.body.activeMatters).toBe(1);
    expect(detail.body.matters.map((m: { id: string }) => m.id)).toEqual([kept.id, archived.id]);
  });

  it("updates a client", async () => {
    const client = await apiCreateClient(cookie);
    const result = await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: client.id },
      body: clientInput({ contactName: "Claire Beaumont", phone: "" }),
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ contactName: "Claire Beaumont", phone: null });
  });

  it("refuses to archive a client with active matters, then archives once they are archived", async () => {
    const client = await apiCreateClient(cookie);
    const matter = await apiCreateMatter(cookie, client.id);
    const blocked = await call(archiveRoute, "POST", "/x", { cookie, params: { id: client.id } });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toMatch(/1 active matter/);

    await call(archiveMatterRoute, "POST", "/x", { cookie, params: { id: matter.id } });
    const archived = await call(archiveRoute, "POST", "/x", { cookie, params: { id: client.id } });
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    // Nothing is deleted: the client and its matter remain.
    expect((await pool.query(`SELECT 1 FROM clients`)).rowCount).toBe(1);
    expect((await pool.query(`SELECT 1 FROM matters`)).rowCount).toBe(1);
  });

  it("hides archived clients from lists and pickers, blocks edits and new matters, and restores", async () => {
    const client = await apiCreateClient(cookie);
    await call(archiveRoute, "POST", "/x", { cookie, params: { id: client.id } });

    expect((await call(listRoute, "GET", "/api/clients", { cookie })).body.total).toBe(0);
    const archivedList = await call(listRoute, "GET", "/api/clients?archived=true", { cookie });
    expect(archivedList.body.total).toBe(1);
    const options = await call(optionsRoute, "GET", "/api/clients/options", { cookie });
    expect(options.body.items).toEqual([]);

    const edit = await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: client.id },
      body: clientInput(),
    });
    expect(edit.status).toBe(409);
    await expect(apiCreateMatter(cookie, client.id)).rejects.toThrow(/archived/);

    const restored = await call(restoreRoute, "POST", "/x", { cookie, params: { id: client.id } });
    expect(restored.body.archivedAt).toBeNull();
    await expect(apiCreateMatter(cookie, client.id)).resolves.toBeDefined();
  });

  it("returns 404 for unknown or malformed ids", async () => {
    expect((await call(getRoute, "GET", "/x", { cookie, params: { id: uuid() } })).status).toBe(
      404,
    );
    const malformed = await call(getRoute, "GET", "/x", { cookie, params: { id: "1 OR 1=1" } });
    expect(malformed.status).toBe(404);
    const archive = await call(archiveRoute, "POST", "/x", { cookie, params: { id: uuid() } });
    expect(archive.status).toBe(404);
  });
});
