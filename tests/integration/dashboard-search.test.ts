import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { POST as archiveRoute } from "@/app/api/matters/[id]/archive/route";
import { PATCH as updateTaskRoute } from "@/app/api/matters/[id]/tasks/[taskId]/route";
import { POST as createTaskRoute } from "@/app/api/matters/[id]/tasks/route";
import { GET as searchRoute } from "@/app/api/search/route";
import { addDays, todayIso } from "@/lib/dates";
import { call, login, seedAdmin } from "./api";
import { pool, resetDatabase } from "./helpers";
import { apiCreateClient, apiCreateMatter } from "./workspace-fixtures";

let cookie: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  cookie = await login();
});
afterAll(() => pool.end());

describe("dashboard", () => {
  it("derives every figure from the current records", async () => {
    const empty = await call(dashboardRoute, "GET", "/api/dashboard", { cookie });
    expect(empty.body.counts).toEqual({
      openMatters: 0,
      openTasks: 0,
      overdueTasks: 0,
      activeClients: 0,
      deadlinesThisWeek: 0,
      needsReview: 0,
      awaitingSignature: 0,
    });

    const client = await apiCreateClient(cookie);
    const today = todayIso();
    const open = await apiCreateMatter(cookie, client.id, {
      keyDates: [
        { label: "Filing", date: addDays(today, 2), isDeadline: true },
        { label: "Completion", date: addDays(today, 30), isDeadline: true },
      ],
    });
    await apiCreateMatter(cookie, client.id, { status: "ON_HOLD", title: "Paused" });
    const archived = await apiCreateMatter(cookie, client.id, {
      title: "Archived",
      keyDates: [{ label: "Ignored", date: addDays(today, 1), isDeadline: true }],
    });
    const task = (body: Record<string, unknown>, id = open.id) =>
      call(createTaskRoute, "POST", "/x", { cookie, params: { id }, body });
    await task({ title: "Overdue", dueOn: addDays(today, -1) });
    await task({ title: "Later", dueOn: addDays(today, 3) });
    const done = (await task({ title: "Done", dueOn: addDays(today, -4) })).body;
    await call(updateTaskRoute, "PATCH", "/x", {
      cookie,
      params: { id: open.id, taskId: done.id },
      body: { completed: true },
    });
    await task({ title: "Archived overdue", dueOn: addDays(today, -1) }, archived.id);
    await call(archiveRoute, "POST", "/x", { cookie, params: { id: archived.id } });

    const result = await call(dashboardRoute, "GET", "/api/dashboard", { cookie });
    expect(result.body.today).toBe(today);
    expect(result.body.counts).toEqual({
      openMatters: 1,
      openTasks: 2,
      overdueTasks: 1,
      activeClients: 1,
      deadlinesThisWeek: 1,
      needsReview: 0,
      awaitingSignature: 0,
    });
    expect(result.body.overdueTasks.map((t: { title: string }) => t.title)).toEqual(["Overdue"]);
    expect(result.body.upcomingDates.map((k: { label: string }) => k.label)).toEqual([
      "Filing",
      "Completion",
    ]);
    expect(result.body.recentMatters.map((m: { title: string }) => m.title)).not.toContain(
      "Archived",
    );
    expect(result.body.activity.length).toBeGreaterThan(0);
  });
});

describe("global search", () => {
  it("finds active matters and clients on the server", async () => {
    const client = await apiCreateClient(cookie, { name: "Halcyon Foods Ltd." });
    await apiCreateMatter(cookie, client.id, { title: "Supplier Framework Agreement" });
    const hidden = await apiCreateMatter(cookie, client.id, { title: "Supplier Archive" });
    await call(archiveRoute, "POST", "/x", { cookie, params: { id: hidden.id } });

    const result = await call(searchRoute, "GET", "/api/search?q=supplier", { cookie });
    expect(result.body.matters.map((m: { title: string }) => m.title)).toEqual([
      "Supplier Framework Agreement",
    ]);
    const byClient = await call(searchRoute, "GET", "/api/search?q=halcyon", { cookie });
    expect(byClient.body.clients.map((c: { name: string }) => c.name)).toEqual([
      "Halcyon Foods Ltd.",
    ]);
    expect(byClient.body.matters).toHaveLength(1);
  });

  it("requires at least two characters and a session", async () => {
    expect((await call(searchRoute, "GET", "/api/search?q=a", { cookie })).status).toBe(422);
    expect((await call(searchRoute, "GET", "/api/search?q=ab")).status).toBe(401);
  });
});
