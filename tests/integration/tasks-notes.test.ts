import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as activityRoute } from "@/app/api/matters/[id]/activity/route";
import { PATCH as updateNoteRoute } from "@/app/api/matters/[id]/notes/[noteId]/route";
import { GET as listNotesRoute, POST as createNoteRoute } from "@/app/api/matters/[id]/notes/route";
import { GET as getMatterRoute } from "@/app/api/matters/[id]/route";
import { PATCH as updateTaskRoute } from "@/app/api/matters/[id]/tasks/[taskId]/route";
import { GET as listTasksRoute, POST as createTaskRoute } from "@/app/api/matters/[id]/tasks/route";
import { addDays, todayIso } from "@/lib/dates";
import { activityOf, call, login, seedAdmin } from "./api";
import { pool, resetDatabase, uuid } from "./helpers";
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

const createTask = (id: string, body: Record<string, unknown>) =>
  call(createTaskRoute, "POST", "/x", { cookie, params: { id }, body });
const patchTask = (id: string, taskId: string, body: Record<string, unknown>) =>
  call(updateTaskRoute, "PATCH", "/x", { cookie, params: { id, taskId }, body });
const taskTitles = async (filter: string) =>
  (
    await call(listTasksRoute, "GET", `/x?filter=${filter}`, { cookie, params: { id: matterId } })
  ).body.items.map((t: { title: string }) => t.title);

describe("tasks", () => {
  it("creates a task with TASK_CREATED linked to the task", async () => {
    const result = await createTask(matterId, { title: "Verify SDLT return", dueOn: "2026-12-20" });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      title: "Verify SDLT return",
      dueOn: "2026-12-20",
      completedAt: null,
    });
    const events = await activityOf(matterId);
    expect(events.at(-1)).toMatchObject({ type: "TASK_CREATED", task_id: result.body.id });
  });

  it("completes and reopens a task, one event per transition", async () => {
    const task = (await createTask(matterId, { title: "Check authority", dueOn: "" })).body;
    const done = await patchTask(matterId, task.id, { completed: true });
    expect(done.body.completedAt).not.toBeNull();
    await patchTask(matterId, task.id, { completed: true }); // already done: no event
    const reopened = await patchTask(matterId, task.id, { completed: false });
    expect(reopened.body.completedAt).toBeNull();
    expect((await activityOf(matterId)).map((e) => e.type)).toEqual([
      "MATTER_CREATED",
      "TASK_CREATED",
      "TASK_COMPLETED",
      "TASK_REOPENED",
    ]);
  });

  it("edits title and due date with TASK_UPDATED; an unchanged edit writes nothing", async () => {
    const task = (await createTask(matterId, { title: "Draft", dueOn: "" })).body;
    await patchTask(matterId, task.id, { title: "Draft", dueOn: "" });
    const edited = await patchTask(matterId, task.id, {
      title: "Draft lease",
      dueOn: "2027-01-05",
    });
    expect(edited.body).toMatchObject({ title: "Draft lease", dueOn: "2027-01-05" });
    const events = await activityOf(matterId);
    expect(events.map((e) => e.type)).toEqual(["MATTER_CREATED", "TASK_CREATED", "TASK_UPDATED"]);
    expect(events[2].metadata).toEqual({ title: "Draft lease", changes: ["title", "dueOn"] });
  });

  it("identifies overdue tasks and filters by status", async () => {
    const overdue = await createTask(matterId, {
      title: "Overdue",
      dueOn: addDays(todayIso(), -2),
    });
    expect(overdue.body.overdue).toBe(true);
    await createTask(matterId, { title: "Upcoming", dueOn: addDays(todayIso(), 2) });
    const finished = await createTask(matterId, {
      title: "Finished",
      dueOn: addDays(todayIso(), -5),
    });
    await patchTask(matterId, finished.body.id, { completed: true });

    expect(await taskTitles("all")).toEqual(["Overdue", "Upcoming", "Finished"]);
    expect(await taskTitles("open")).toEqual(["Overdue", "Upcoming"]);
    expect(await taskTitles("overdue")).toEqual(["Overdue"]);
    expect(await taskTitles("completed")).toEqual(["Finished"]);
    const matter = await call(getMatterRoute, "GET", "/x", { cookie, params: { id: matterId } });
    expect(matter.body.taskCounts).toEqual({ open: 2, completed: 1, overdue: 1 });
  });

  it("keeps tasks inside their matter: a task id under another matter is not found", async () => {
    const task = (await createTask(matterId, { title: "Mine", dueOn: "" })).body;
    const crossed = await patchTask(otherMatterId, task.id, { completed: true });
    expect(crossed.status).toBe(404);
    const { rows } = await pool.query(`SELECT completed_at FROM tasks WHERE id = $1`, [task.id]);
    expect(rows[0].completed_at).toBeNull();
    expect((await activityOf(otherMatterId)).map((e) => e.type)).toEqual(["MATTER_CREATED"]);
  });

  it("validates task input", async () => {
    const bad = await createTask(matterId, { title: " ", dueOn: "31/12/2026" });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.fieldErrors).sort()).toEqual(["dueOn", "title"]);
    const empty = await patchTask(matterId, uuid(), {});
    expect(empty.status).toBe(422);
    const missing = await createTask(uuid(), { title: "x", dueOn: "" });
    expect(missing.status).toBe(404);
  });
});

describe("internal notes", () => {
  const createNote = (id: string, body: string) =>
    call(createNoteRoute, "POST", "/x", { cookie, params: { id }, body: { body } });

  it("creates, lists (newest first) and edits notes with NOTE_ADDED / NOTE_UPDATED", async () => {
    const first = (await createNote(matterId, "Landlord accepted the revised cap.")).body;
    await createNote(matterId, "Client confirmed board resolution.");
    const listed = await call(listNotesRoute, "GET", "/x", { cookie, params: { id: matterId } });
    expect(listed.body.items.map((n: { body: string }) => n.body)).toEqual([
      "Client confirmed board resolution.",
      "Landlord accepted the revised cap.",
    ]);
    expect(listed.body.items[0].author.name).toBe("Eleanor Vance");

    const edited = await call(updateNoteRoute, "PATCH", "/x", {
      cookie,
      params: { id: matterId, noteId: first.id },
      body: { body: "Landlord accepted the revised cap (CPI + 1.5%)." },
    });
    expect(edited.body.body).toBe("Landlord accepted the revised cap (CPI + 1.5%).");
    const types = (await activityOf(matterId)).map((e) => e.type);
    expect(types).toEqual(["MATTER_CREATED", "NOTE_ADDED", "NOTE_ADDED", "NOTE_UPDATED"]);
  });

  it("keeps notes inside their matter and off unauthenticated requests", async () => {
    const note = (await createNote(matterId, "Privileged")).body;
    const crossed = await call(updateNoteRoute, "PATCH", "/x", {
      cookie,
      params: { id: otherMatterId, noteId: note.id },
      body: { body: "Overwritten" },
    });
    expect(crossed.status).toBe(404);
    const anonymous = await call(listNotesRoute, "GET", "/x", { params: { id: matterId } });
    expect(anonymous.status).toBe(401);
    expect(JSON.stringify(anonymous.body)).not.toContain("Privileged");
  });

  it("only lets the author edit a note", async () => {
    const note = (await createNote(matterId, "Mine")).body;
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO admin_users (id, email, name, password_hash, updated_at)
       VALUES ($1, 'other@valehart.example', 'Other Admin', 'x', now()) RETURNING id`,
      [uuid()],
    );
    await pool.query(`UPDATE notes SET author_id = $1 WHERE id = $2`, [rows[0].id, note.id]);
    const result = await call(updateNoteRoute, "PATCH", "/x", {
      cookie,
      params: { id: matterId, noteId: note.id },
      body: { body: "Changed" },
    });
    expect(result.status).toBe(403);
  });

  it("rejects an empty or oversized note", async () => {
    expect((await createNote(matterId, "   ")).status).toBe(422);
    expect((await createNote(matterId, "x".repeat(5001))).status).toBe(422);
  });
});

describe("activity feed", () => {
  it("returns a matter's events newest first, scoped to that matter", async () => {
    await createTask(matterId, { title: "One", dueOn: "" });
    const result = await call(activityRoute, "GET", "/x?limit=10", {
      cookie,
      params: { id: matterId },
    });
    expect(result.body.items.map((e: { type: string }) => e.type)).toEqual([
      "TASK_CREATED",
      "MATTER_CREATED",
    ]);
    expect(result.body.items[0].task).toEqual({ title: "One" });
    expect(
      result.body.items.every((e: { matter: { id: string } }) => e.matter.id === matterId),
    ).toBe(true);
  });
});
