import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Baseline,
  createBaseline,
  createClientSignatureRequest,
  createDocumentRequest,
  createMatter,
  createDocument,
} from "./fixtures";
import { expectPgError, PgError, pool, resetDatabase, uuid } from "./helpers";

afterAll(() => pool.end());

type Subject = "none" | "document" | "request" | "signature" | "task";
const COLUMN: Record<Exclude<Subject, "none">, string> = {
  document: "document_id",
  request: "document_request_id",
  signature: "signature_request_id",
  task: "task_id",
};

/** The expected subject for every activity type. LINK_REISSUED accepts a request or a signature. */
function expectedSubjects(type: string): Subject[] {
  if (
    ["MATTER_CREATED", "MATTER_UPDATED", "MATTER_ARCHIVED", "NOTE_ADDED", "NOTE_UPDATED"].includes(
      type,
    )
  )
    return ["none"];
  if (type === "LINK_REISSUED") return ["request", "signature"];
  if (type.startsWith("TASK_")) return ["task"];
  if (type.startsWith("DOCUMENT_")) return ["document"];
  if (type.startsWith("REQUEST_")) return ["request"];
  if (type.startsWith("SIGNATURE_")) return ["signature"];
  throw new Error(`No subject rule in the test for activity type ${type}`);
}

let b: Baseline;
let ids: Record<Exclude<Subject, "none">, string>;
let activityTypes: string[];

beforeAll(async () => {
  // Read every value of the database enum so new activity types are covered automatically.
  const { rows } = await pool.query<{ v: string }>(
    `SELECT unnest(enum_range(NULL::activity_type))::text AS v`,
  );
  activityTypes = rows.map((r) => r.v);
});

beforeEach(async () => {
  await resetDatabase();
  b = await createBaseline();
  const task = await pool.query(
    `INSERT INTO tasks (id, matter_id, title, created_by_id, updated_at) VALUES ($1, $2, 'Task', $3, now()) RETURNING id`,
    [uuid(), b.matter.id, b.admin.id],
  );
  ids = {
    document: b.document.id,
    request: (await createDocumentRequest(b)).id,
    signature: (await createClientSignatureRequest(b)).id,
    task: task.rows[0].id,
  };
});

function insertEvent(type: string, subjects: Exclude<Subject, "none">[], matterId = b.matter.id) {
  const cols = subjects.map((s) => COLUMN[s]);
  const values = subjects.map((s) => ids[s]);
  return pool.query(
    `INSERT INTO activity_events (id, matter_id, type, actor_type, actor_admin_id, actor_label ${cols.map((c) => `, ${c}`).join("")})
     VALUES ($1, $2, $3, 'ADMIN', $4, 'Eleanor Vance' ${values.map((_, i) => `, $${i + 5}`).join("")})`,
    [uuid(), matterId, type, b.admin.id, ...values],
  );
}

describe("activity events (#26, #39)", () => {
  it("has a subject rule for every activity type in the database enum", async () => {
    expect(activityTypes.length).toBeGreaterThanOrEqual(25);
    for (const type of activityTypes) {
      const allowed = expectedSubjects(type);
      // Each allowed subject combination is accepted.
      for (const subject of allowed) {
        await expect(insertEvent(type, subject === "none" ? [] : [subject])).resolves.toBeDefined();
      }
      // Every other single subject, and no subject (when one is required), is rejected.
      const singles: Subject[] = ["none", "document", "request", "signature", "task"];
      for (const subject of singles.filter((s) => !allowed.includes(s))) {
        await expectPgError(insertEvent(type, subject === "none" ? [] : [subject]), PgError.check);
      }
    }
  });

  it("rejects two subjects at once, including LINK_REISSUED with both", async () => {
    await expectPgError(insertEvent("LINK_REISSUED", ["request", "signature"]), PgError.check);
    await expectPgError(insertEvent("DOCUMENT_UPLOADED", ["document", "task"]), PgError.check);
  });

  it("requires the actor to match the actor type", async () => {
    await expectPgError(
      pool.query(
        `INSERT INTO activity_events (id, matter_id, type, actor_type, actor_label) VALUES ($1, $2, 'MATTER_UPDATED', 'ADMIN', 'x')`,
        [uuid(), b.matter.id],
      ),
      PgError.check,
    );
    await expectPgError(
      pool.query(
        `INSERT INTO activity_events (id, matter_id, type, actor_type, actor_admin_id, actor_label)
         VALUES ($1, $2, 'MATTER_UPDATED', 'CLIENT', $3, 'x')`,
        [uuid(), b.matter.id, b.admin.id],
      ),
      PgError.check,
    );
  });

  it("keeps subjects within the event's matter (#1)", async () => {
    const otherMatter = await createMatter(b.admin.id, b.client.id);
    await expectPgError(
      insertEvent("DOCUMENT_UPLOADED", ["document"], otherMatter.id),
      PgError.foreignKey,
    );
    await expectPgError(insertEvent("TASK_CREATED", ["task"], otherMatter.id), PgError.foreignKey);
    await expectPgError(
      insertEvent("REQUEST_CREATED", ["request"], otherMatter.id),
      PgError.foreignKey,
    );
    await expectPgError(
      insertEvent("SIGNATURE_SENT", ["signature"], otherMatter.id),
      PgError.foreignKey,
    );
    // Sanity: a document in the other matter is fine as its own subject there.
    ids.document = (await createDocument(otherMatter.id)).id;
    await expect(
      insertEvent("DOCUMENT_UPLOADED", ["document"], otherMatter.id),
    ).resolves.toBeDefined();
  });

  it("is append-only (#5)", async () => {
    await insertEvent("MATTER_UPDATED", []);
    await expectPgError(
      pool.query(`UPDATE activity_events SET actor_label = 'x'`),
      PgError.restrict,
    );
    await expectPgError(pool.query(`DELETE FROM activity_events`), PgError.restrict);
  });
});
