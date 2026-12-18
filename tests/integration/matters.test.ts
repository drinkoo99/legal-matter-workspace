import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as archiveClientRoute } from "@/app/api/clients/[id]/archive/route";
import { POST as archiveRoute } from "@/app/api/matters/[id]/archive/route";
import { POST as restoreRoute } from "@/app/api/matters/[id]/restore/route";
import { GET as getRoute, PATCH as updateRoute } from "@/app/api/matters/[id]/route";
import { POST as createTaskRoute } from "@/app/api/matters/[id]/tasks/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/matters/route";
import { addDays, todayIso } from "@/lib/dates";
import { activityOf, call, login, seedAdmin } from "./api";
import { pool, resetDatabase, uuid } from "./helpers";
import { apiCreateClient, apiCreateMatter, matterInput } from "./workspace-fixtures";

let cookie: string;
let adminId: string;
let clientId: string;
const year = todayIso().slice(0, 4);

beforeEach(async () => {
  await resetDatabase();
  adminId = await seedAdmin();
  cookie = await login();
  clientId = (await apiCreateClient(cookie)).id;
});
afterAll(() => pool.end());

/** A matter update body: every editable field, no client. */
const updateBody = (fields: Record<string, unknown> = {}) => {
  const body: Record<string, unknown> = matterInput(clientId, fields);
  delete body.clientId;
  return body;
};

describe("matter creation", () => {
  it("assigns the next reference from the counter and records MATTER_CREATED", async () => {
    await pool.query(`INSERT INTO matter_reference_counters (year, last_value) VALUES ($1, 14)`, [
      Number(year),
    ]);
    const result = await call(createRoute, "POST", "/api/matters", {
      cookie,
      // A reference sent by the browser is ignored: the server always assigns it.
      body: { ...matterInput(clientId), reference: "MAT-1999-001" },
    });
    expect(result.status).toBe(201);
    expect(result.body.reference).toBe(`MAT-${year}-015`);
    expect(result.body.createdBy).toEqual({ name: "Eleanor Vance" });
    expect(await activityOf(result.body.id)).toEqual([
      {
        type: "MATTER_CREATED",
        actor_type: "ADMIN",
        actor_admin_id: adminId,
        actor_label: "Eleanor Vance",
        task_id: null,
        metadata: { reference: `MAT-${year}-015`, title: "Commercial Lease Agreement" },
      },
    ]);
  });

  it("gives concurrent creations distinct consecutive references", async () => {
    const created = await Promise.all(
      Array.from({ length: 6 }, (_, i) => apiCreateMatter(cookie, clientId, { title: `M${i}` })),
    );
    const numbers = created.map((m) => Number(m.reference.slice(-3))).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("rejects an unknown client, an invalid client id and invalid fields", async () => {
    const unknown = await call(createRoute, "POST", "/api/matters", {
      cookie,
      body: matterInput(uuid()),
    });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.fieldErrors.clientId).toBeDefined();

    const invalid = await call(createRoute, "POST", "/api/matters", {
      cookie,
      body: matterInput("not-a-uuid", {
        title: "",
        status: "ARCHIVED",
        openedOn: "2026-02-30",
        keyDates: [{ label: "", date: "soon", isDeadline: true }],
      }),
    });
    expect(invalid.status).toBe(422);
    expect(Object.keys(invalid.body.error.fieldErrors).sort()).toEqual([
      "clientId",
      "keyDates.0.date",
      "keyDates.0.label",
      "openedOn",
      "status",
      "title",
    ]);
    expect((await pool.query(`SELECT 1 FROM matters`)).rowCount).toBe(0);
    // A failed creation does not consume a reference number.
    expect((await pool.query(`SELECT 1 FROM matter_reference_counters`)).rowCount).toBe(0);
  });

  it("stores key dates with the matter", async () => {
    const matter = await apiCreateMatter(cookie, clientId, {
      keyDates: [
        { label: "Term start", date: "2027-01-01", isDeadline: false },
        { label: "Completion deadline", date: "2026-12-22", isDeadline: true },
      ],
    });
    const detail = await call(getRoute, "GET", "/x", { cookie, params: { id: matter.id } });
    expect(
      detail.body.keyDates.map((k: { label: string; date: string }) => [k.label, k.date]),
    ).toEqual([
      ["Completion deadline", "2026-12-22"],
      ["Term start", "2027-01-01"],
    ]);
  });
});

describe("matter updates", () => {
  it("records the changed fields once, and writes nothing for a no-op save", async () => {
    const matter = await apiCreateMatter(cookie, clientId);
    const noop = await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: matter.id },
      body: updateBody(),
    });
    expect(noop.status).toBe(200);
    expect(await activityOf(matter.id)).toHaveLength(1);

    const changed = await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: matter.id },
      body: updateBody({
        status: "ON_HOLD",
        priority: "LOW",
        keyDates: [{ label: "Filing deadline", date: addDays(todayIso(), 3), isDeadline: true }],
      }),
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ status: "ON_HOLD", priority: "LOW" });
    expect(changed.body.keyDates).toHaveLength(1);
    const events = await activityOf(matter.id);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      type: "MATTER_UPDATED",
      metadata: {
        changes: ["status", "priority", "keyDates"],
        status: { from: "OPEN", to: "ON_HOLD" },
      },
    });
  });

  it("ignores any attempt to move a matter to another client", async () => {
    const matter = await apiCreateMatter(cookie, clientId);
    const other = await apiCreateClient(cookie, { name: "Other Ltd." });
    await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: matter.id },
      body: { ...updateBody({ title: "Renamed" }), clientId: other.id },
    });
    const detail = await call(getRoute, "GET", "/x", { cookie, params: { id: matter.id } });
    expect(detail.body.client.id).toBe(clientId);
    expect(detail.body.title).toBe("Renamed");
  });
});

describe("archiving matters", () => {
  it("archives (read-only, hidden from the default list) and restores, with activity", async () => {
    const matter = await apiCreateMatter(cookie, clientId);
    const archived = await call(archiveRoute, "POST", "/x", { cookie, params: { id: matter.id } });
    expect(archived.body.archivedAt).not.toBeNull();
    // Archiving twice is idempotent: no second event.
    await call(archiveRoute, "POST", "/x", { cookie, params: { id: matter.id } });

    expect((await call(listRoute, "GET", "/api/matters", { cookie })).body.total).toBe(0);
    const withArchived = await call(listRoute, "GET", "/api/matters?archived=true", { cookie });
    expect(withArchived.body.total).toBe(1);

    const edit = await call(updateRoute, "PATCH", "/x", {
      cookie,
      params: { id: matter.id },
      body: updateBody({ title: "Edited" }),
    });
    expect(edit.status).toBe(409);
    const task = await call(createTaskRoute, "POST", "/x", {
      cookie,
      params: { id: matter.id },
      body: { title: "New task", dueOn: "" },
    });
    expect(task.status).toBe(409);

    const restored = await call(restoreRoute, "POST", "/x", { cookie, params: { id: matter.id } });
    expect(restored.body.archivedAt).toBeNull();
    expect((await activityOf(matter.id)).map((e) => e.type)).toEqual([
      "MATTER_CREATED",
      "MATTER_ARCHIVED",
      "MATTER_UPDATED",
    ]);
  });

  it("cannot restore a matter while its client is archived", async () => {
    const matter = await apiCreateMatter(cookie, clientId);
    await call(archiveRoute, "POST", "/x", { cookie, params: { id: matter.id } });
    await call(archiveClientRoute, "POST", "/x", { cookie, params: { id: clientId } });
    const result = await call(restoreRoute, "POST", "/x", { cookie, params: { id: matter.id } });
    expect(result.status).toBe(409);
  });
});

describe("matter list search, filters and sorting", () => {
  beforeEach(async () => {
    const halcyon = await apiCreateClient(cookie, { name: "Halcyon Foods Ltd." });
    await apiCreateMatter(cookie, clientId, { title: "Commercial Lease", priority: "HIGH" });
    await apiCreateMatter(cookie, halcyon.id, {
      title: "Share Purchase",
      status: "ON_HOLD",
      priority: "URGENT",
      practiceArea: "Corporate",
      keyDates: [
        { label: "Long stop", date: addDays(todayIso(), 20), isDeadline: true },
        { label: "Signing", date: addDays(todayIso(), 5), isDeadline: true },
        { label: "Past filing", date: addDays(todayIso(), -3), isDeadline: true },
      ],
    });
    await apiCreateMatter(cookie, halcyon.id, { title: "Supplier Agreement", priority: "LOW" });
  });

  const titles = async (query: string) =>
    (await call(listRoute, "GET", `/api/matters${query}`, { cookie })).body.items.map(
      (m: { title: string }) => m.title,
    );

  it("searches by title, reference and client name", async () => {
    expect(await titles("?q=lease")).toEqual(["Commercial Lease"]);
    expect(await titles(`?q=MAT-${year}-002`)).toEqual(["Share Purchase"]);
    expect((await titles("?q=halcyon")).sort()).toEqual(["Share Purchase", "Supplier Agreement"]);
    expect(await titles("?q=no-such-matter")).toEqual([]);
  });

  it("filters by status, priority and practice area", async () => {
    expect(await titles("?status=ON_HOLD")).toEqual(["Share Purchase"]);
    expect(await titles("?priority=LOW")).toEqual(["Supplier Agreement"]);
    expect(await titles("?practiceArea=Corporate")).toEqual(["Share Purchase"]);
    expect((await call(listRoute, "GET", "/api/matters?status=WON", { cookie })).status).toBe(422);
  });

  it("sorts by priority and client, and reports facets", async () => {
    expect(await titles("?sort=priority")).toEqual([
      "Share Purchase",
      "Commercial Lease",
      "Supplier Agreement",
    ]);
    // Client name, then reference.
    expect(await titles("?sort=client")).toEqual([
      "Share Purchase",
      "Supplier Agreement",
      "Commercial Lease",
    ]);
    expect((await titles("?sort=client&dir=desc"))[0]).toBe("Commercial Lease");
    const page = await call(listRoute, "GET", "/api/matters", { cookie });
    expect(page.body.openCount).toBe(2);
    expect(page.body.practiceAreas).toEqual(["Commercial Real Estate", "Corporate"]);
  });

  it("shows the next upcoming deadline (past deadlines are skipped)", async () => {
    const page = await call(listRoute, "GET", "/api/matters?q=share", { cookie });
    expect(page.body.items[0].nextDeadline).toEqual({
      label: "Signing",
      date: addDays(todayIso(), 5),
    });
  });
});
