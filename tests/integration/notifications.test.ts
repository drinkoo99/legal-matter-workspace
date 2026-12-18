import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as createRequestRoute } from "@/app/api/matters/[id]/requests/route";
import { POST as readRoute } from "@/app/api/notifications/read/route";
import { GET as listRoute } from "@/app/api/notifications/route";
import { POST as publicFinalize } from "@/app/api/public/upload/[token]/uploads/[uploadId]/finalize/route";
import { POST as publicUpload } from "@/app/api/public/upload/[token]/uploads/route";
import { PUT as localPut } from "@/app/api/storage/local/route";
import { makePdf } from "../support/pdf";
import { call, login, ORIGIN, seedAdmin } from "./api";
import { pool, resetDatabase } from "./helpers";
import { latestLinkToken } from "./links";
import { apiCreateClient, apiCreateMatter } from "./workspace-fixtures";

let cookie: string;
let matterId: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
  matterId = (await apiCreateMatter(cookie, (await apiCreateClient(cookie)).id)).id;
});
afterAll(() => pool.end());

async function clientSubmits(title: string) {
  const created = await call(createRequestRoute, "POST", "/x", {
    cookie,
    params: { id: matterId },
    body: { title, instructions: "", dueOn: "", category: "OTHER" },
  });
  const token = await latestLinkToken({ documentRequestId: created.body.id });
  const bytes = await makePdf();
  const ticket = await call(publicUpload, "POST", "/x", {
    params: { token },
    body: { fileName: "a.pdf", sizeBytes: bytes.length, contentType: "application/pdf" },
  });
  await localPut(
    new Request(`${ORIGIN}${ticket.body.uploadUrl}`, { method: "PUT", body: Buffer.from(bytes) }),
  );
  await call(publicFinalize, "POST", "/x", { params: { token, uploadId: ticket.body.uploadId } });
}

describe("notifications", () => {
  it("are created for client activity and can be marked read", async () => {
    await clientSubmits("Board resolution");
    await clientSubmits("Insurance certificate");
    const list = await call(listRoute, "GET", "/x", { cookie });
    expect(list.body.unread).toBe(2);
    expect(list.body.items[0]).toMatchObject({
      title: expect.stringContaining("Insurance certificate"),
      href: `/matters/${matterId}`,
      readAt: null,
    });

    const one = await call(readRoute, "POST", "/x", {
      cookie,
      body: { ids: [list.body.items[0].id] },
    });
    expect(one.body.unread).toBe(1);
    const all = await call(readRoute, "POST", "/x", { cookie, body: { all: true } });
    expect(all.body.unread).toBe(0);
    expect(all.body.items.every((n: { readAt: string | null }) => n.readAt !== null)).toBe(true);
  });

  it("are not created for the firm's own actions", async () => {
    await call(createRequestRoute, "POST", "/x", {
      cookie,
      params: { id: matterId },
      body: { title: "X", instructions: "", dueOn: "", category: "OTHER" },
    });
    expect((await call(listRoute, "GET", "/x", { cookie })).body.unread).toBe(0);
  });

  it("require a session and a valid body", async () => {
    expect((await call(listRoute, "GET", "/x")).status).toBe(401);
    expect((await call(readRoute, "POST", "/x", { cookie, body: { ids: ["nope"] } })).status).toBe(
      422,
    );
    expect((await call(readRoute, "POST", "/x", { cookie, body: { all: false } })).status).toBe(
      422,
    );
  });
});
