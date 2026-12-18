import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as archiveMatterRoute } from "@/app/api/matters/[id]/archive/route";
import { GET as indexRoute } from "@/app/api/documents/route";
import { GET as searchRoute } from "@/app/api/search/route";
import { makePdf } from "../support/pdf";
import { call, login, seedAdmin } from "./api";
import { pool, resetDatabase } from "./helpers";
import { apiCreateClient, apiCreateMatter, apiUploadDocument } from "./workspace-fixtures";

let cookie: string;
let matterId: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
  const client = await apiCreateClient(cookie, { name: "Halcyon Foods Ltd." });
  matterId = (await apiCreateMatter(cookie, client.id, { title: "Supplier Agreement" })).id;
});
afterAll(() => pool.end());

const titles = async (query = "") =>
  (await call(indexRoute, "GET", `/api/documents${query}`, { cookie })).body.items.map(
    (d: { title: string }) => d.title,
  );

describe("document index", () => {
  it("lists documents of active matters and searches title, file, matter and client", async () => {
    await apiUploadDocument(cookie, matterId, await makePdf(), "Master Services Agreement");
    await apiUploadDocument(cookie, matterId, await makePdf(), "Board Minutes");
    expect((await titles()).sort()).toEqual(["Board Minutes", "Master Services Agreement"]);
    expect(await titles("?q=master")).toEqual(["Master Services Agreement"]);
    expect(await titles("?q=board%20minutes.pdf")).toEqual(["Board Minutes"]);
    expect((await titles("?q=halcyon")).length).toBe(2);
    expect((await titles("?q=supplier")).length).toBe(2);
    expect(await titles("?category=CORPORATE")).toEqual([]);
    expect((await titles("?category=LEASE")).length).toBe(2);
    expect(await titles("?origin=CLIENT")).toEqual([]);
    const page = await call(indexRoute, "GET", "/api/documents?pageSize=1", { cookie });
    expect(page.body).toMatchObject({ total: 2, pageSize: 1 });
  });

  it("hides archived matters' documents and requires a session", async () => {
    await apiUploadDocument(cookie, matterId, await makePdf(), "Lease");
    await call(archiveMatterRoute, "POST", "/x", { cookie, params: { id: matterId } });
    expect(await titles()).toEqual([]);
    expect((await call(indexRoute, "GET", "/api/documents")).status).toBe(401);
    expect((await call(indexRoute, "GET", "/api/documents?category=MEMO", { cookie })).status).toBe(
      422,
    );
  });

  it("includes documents in the global search", async () => {
    await apiUploadDocument(cookie, matterId, await makePdf(), "Indemnity Letter");
    const result = await call(searchRoute, "GET", "/api/search?q=indemnity", { cookie });
    expect(result.body.documents).toEqual([
      expect.objectContaining({
        title: "Indemnity Letter",
        matter: expect.objectContaining({ id: matterId }),
      }),
    ]);
  });
});
