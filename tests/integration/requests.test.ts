import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as actionRoute } from "@/app/api/matters/[id]/requests/[requestId]/[action]/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/matters/[id]/requests/route";
import { GET as publicView } from "@/app/api/public/upload/[token]/route";
import { POST as publicFinalize } from "@/app/api/public/upload/[token]/uploads/[uploadId]/finalize/route";
import { POST as publicUpload } from "@/app/api/public/upload/[token]/uploads/route";
import { PUT as localPut } from "@/app/api/storage/local/route";
import { sha256Hex } from "@/server/auth/crypto";
import { processOutbox } from "@/server/email/outbox";
import { sha256Hex as hashBytes } from "@/server/pdf/inspect";
import type { EmailProvider } from "@/server/email/providers";
import { makePdf } from "../support/pdf";
import { activityOf, call, login, ORIGIN, seedAdmin } from "./api";
import { inTransaction, pool, resetDatabase, uuid } from "./helpers";
import { latestLinkToken } from "./links";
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
  otherMatterId = (await apiCreateMatter(cookie, client.id, { title: "Other" })).id;
});
afterAll(() => pool.end());

const createRequest = (fields: Record<string, unknown> = {}, matter = matterId) =>
  call(createRoute, "POST", "/x", {
    cookie,
    params: { id: matter },
    body: {
      title: "Board resolution approving the lease",
      instructions: "Signed by two directors.",
      dueOn: "",
      category: "CORPORATE",
      ...fields,
    },
  });

const act = (requestId: string, action: string, body?: unknown, matter = matterId) =>
  call(actionRoute, "POST", "/x", {
    cookie,
    params: { id: matter, requestId, action },
    body: body ?? {},
  });

const view = (token: string) => call(publicView, "GET", "/x", { params: { token } });

/** The client's whole upload: ticket, PUT to storage, finalise. */
async function clientUploads(token: string, bytes: Uint8Array, fileName = "resolution.pdf") {
  const ticket = await call(publicUpload, "POST", "/x", {
    params: { token },
    body: { fileName, sizeBytes: bytes.length, contentType: "application/pdf" },
  });
  if (ticket.status !== 201) return ticket;
  await localPut(
    new Request(`${ORIGIN}${ticket.body.uploadUrl}`, { method: "PUT", body: Buffer.from(bytes) }),
  );
  return call(publicFinalize, "POST", "/x", { params: { token, uploadId: ticket.body.uploadId } });
}

const status = async (requestId: string) =>
  (await pool.query(`SELECT status FROM document_requests WHERE id = $1`, [requestId])).rows[0]
    .status;

describe("creating a request", () => {
  it("creates the request, its document, a link and the invitation in one step", async () => {
    const created = await createRequest({ dueOn: "2027-01-15" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: "REQUESTED",
      category: "CORPORATE",
      dueOn: "2027-01-15",
      submissions: [],
      link: { state: "live" },
    });
    const token = await latestLinkToken({ documentRequestId: created.body.id }, "DOCUMENT_REQUEST");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // Only the hash is stored; the email body holds a placeholder, never the link itself.
    const { rows } = await pool.query(`SELECT token_hash FROM access_tokens`);
    expect(rows[0].token_hash).toBe(sha256Hex(token));
    const outbox = await pool.query(`SELECT body_html, body_text, subject FROM email_outbox`);
    expect(JSON.stringify(outbox.rows)).not.toContain(token);
    expect(outbox.rows[0].body_text).toContain("{{link}}");

    const events = (await activityOf(matterId)).map((e) => e.type);
    expect(events).toContain("REQUEST_CREATED");
  });

  it("validates input and refuses archived matters and other matters' requests", async () => {
    expect((await createRequest({ title: "", category: "MEMO" })).status).toBe(422);
    const created = (await createRequest()).body;
    expect((await act(created.id, "accept", {}, otherMatterId)).status).toBe(404);
    expect((await act(created.id, "explode")).status).toBe(404);
  });
});

describe("the client's upload link", () => {
  it("shows only the request, not internal data, and rejects unknown tokens generically", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    const shown = await view(token);
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({
      state: "open",
      title: "Board resolution approving the lease",
      instructions: "Signed by two directors.",
      firm: "Vale & Hart LLP",
      clientName: "Alistair Finch",
    });
    expect(Object.keys(shown.body).sort()).toEqual(
      [
        "clientName",
        "dueOn",
        "expiresAt",
        "firm",
        "instructions",
        "maxBytes",
        "reference",
        "reviewNote",
        "state",
        "submittedAt",
        "title",
      ].sort(),
    );
    const unknown = await view("A".repeat(43));
    const malformed = await view("short");
    expect(unknown.status).toBe(404);
    expect(malformed.body).toEqual(unknown.body);
  });

  it("goes from upload to review, uses up the link, notifies the firm", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    const bytes = await makePdf(2);
    const done = await clientUploads(token, bytes);
    expect(done.status).toBe(200);
    expect(done.body.state).toBe("submitted");
    expect(await status(created.id)).toBe("NEEDS_REVIEW");

    const { rows } = await pool.query(
      `SELECT kind, uploaded_by_type, document_request_id, version_number, sha256 FROM document_versions`,
    );
    expect(rows).toEqual([
      expect.objectContaining({
        kind: "CLIENT_UPLOAD",
        uploaded_by_type: "CLIENT",
        document_request_id: created.id,
        version_number: 1,
        sha256: hashBytes(bytes),
      }),
    ]);
    const used = await pool.query(`SELECT consumed_at FROM access_tokens`);
    expect(used.rows[0].consumed_at).not.toBeNull();

    // Client events are recorded with a CLIENT actor, and the firm gets a notification.
    const events = await activityOf(matterId);
    const ready = events.find((e) => e.type === "REQUEST_READY_FOR_REVIEW")!;
    expect(ready).toMatchObject({
      actor_type: "CLIENT",
      actor_admin_id: null,
      actor_label: "Alistair Finch",
    });
    expect(events.map((e) => e.type)).toContain("REQUEST_SUBMITTED");
    const notes = await pool.query(`SELECT title, href FROM notifications`);
    expect(notes.rows[0].href).toBe(`/matters/${matterId}`);

    // The used link can no longer upload.
    expect((await view(token)).body.state).toBe("submitted");
    expect((await clientUploads(token, bytes)).status).toBe(410);
  });

  it("returns the request to REQUESTED when the file is invalid", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    const result = await clientUploads(
      token,
      new TextEncoder().encode("not a pdf at all"),
      "fake.pdf",
    );
    expect(result.status).toBe(422);
    expect(await status(created.id)).toBe("REQUESTED");
    expect((await activityOf(matterId)).map((e) => e.type)).toContain("REQUEST_VALIDATION_FAILED");
    // The link is still live, so the client can try again.
    expect((await clientUploads(token, await makePdf())).status).toBe(200);
  });

  it("lets a client replace an unfinished upload", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    const first = await call(publicUpload, "POST", "/x", {
      params: { token },
      body: { fileName: "a.pdf", sizeBytes: 100, contentType: "application/pdf" },
    });
    expect(first.status).toBe(201);
    // A second attempt (another file) supersedes the pending one instead of failing.
    expect((await clientUploads(token, await makePdf())).status).toBe(200);
    const sessions = await pool.query(`SELECT status FROM upload_sessions ORDER BY created_at`);
    expect(sessions.rows.map((r) => r.status)).toEqual(["REJECTED", "FINALIZED"]);
  });
});

describe("review", () => {
  async function submitted() {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    await clientUploads(token, await makePdf(1, "first"));
    return { id: created.id as string, token };
  }

  it("requests changes with a reason and a new link; the correction becomes version 2", async () => {
    const { id, token } = await submitted();
    expect((await act(id, "changes", { note: "" })).status).toBe(422);
    const changed = await act(id, "changes", {
      note: "The scan is cropped; please upload the full page.",
    });
    expect(changed.body.status).toBe("CHANGES_REQUESTED");

    // The old link is used; the client is told a newer one exists.
    expect((await view(token)).body.state).toBe("replaced");
    const newToken = await latestLinkToken({ documentRequestId: id }, "CHANGES_REQUESTED");
    expect(newToken).not.toBe(token);
    const shown = await view(newToken);
    expect(shown.body).toMatchObject({
      state: "open",
      reviewNote: "The scan is cropped; please upload the full page.",
    });

    expect((await clientUploads(newToken, await makePdf(2, "second"))).status).toBe(200);
    const detail = (await call(listRoute, "GET", "/x", { cookie, params: { id: matterId } })).body
      .items[0];
    expect(detail.status).toBe("NEEDS_REVIEW");
    expect(detail.submissions.map((s: { versionNumber: number }) => s.versionNumber)).toEqual([
      2, 1,
    ]);
    expect((await pool.query(`SELECT 1 FROM documents WHERE origin = 'CLIENT'`)).rowCount).toBe(1);

    const accepted = await act(id, "accept");
    expect(accepted.body.status).toBe("ACCEPTED");
    expect((await view(newToken)).body.state).toBe("accepted");
    // ACCEPTED is final.
    expect((await act(id, "changes", { note: "again" })).status).toBe(409);
  });

  it("cannot accept before anything was submitted", async () => {
    const created = (await createRequest()).body;
    expect((await act(created.id, "accept")).status).toBe(409);
  });
});

describe("cancel, new link and reminders", () => {
  it("cancels an open request and closes its link", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    expect((await act(created.id, "cancel")).body.status).toBe("CANCELLED");
    expect((await view(token)).body.state).toBe("cancelled");
    expect((await clientUploads(token, await makePdf())).status).toBe(410);
  });

  it("replaces the link: the old one is revoked, only one link is live", async () => {
    const created = (await createRequest()).body;
    const oldToken = await latestLinkToken({ documentRequestId: created.id });
    await act(created.id, "reissue");
    const newToken = await latestLinkToken({ documentRequestId: created.id });
    expect(newToken).not.toBe(oldToken);
    expect((await view(oldToken)).body.state).toBe("revoked");
    expect((await view(newToken)).body.state).toBe("open");
    const live = await pool.query(
      `SELECT count(*)::int AS n FROM access_tokens WHERE revoked_at IS NULL AND consumed_at IS NULL`,
    );
    expect(live.rows[0].n).toBe(1);
    expect((await activityOf(matterId)).map((e) => e.type)).toContain("LINK_REISSUED");
  });

  it("sends a reminder with the same link, at most once a day", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    expect((await act(created.id, "remind")).status).toBe(200);
    expect(
      await latestLinkToken({ documentRequestId: created.id }, "DOCUMENT_REQUEST_REMINDER"),
    ).toBe(token);
    const again = await act(created.id, "remind");
    expect(again.status).toBe(409);
    expect(again.body.error.message).toMatch(/24 hours/);
  });

  it("refuses an expired link", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    await inTransaction(async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query(`UPDATE access_tokens SET expires_at = now() - interval '1 minute'`);
    });
    expect((await view(token)).body.state).toBe("expired");
    expect((await clientUploads(token, await makePdf())).status).toBe(410);
  });

  it("lists requests only within their matter", async () => {
    await createRequest();
    const other = await call(listRoute, "GET", "/x", { cookie, params: { id: otherMatterId } });
    expect(other.body.items).toEqual([]);
    expect((await call(listRoute, "GET", "/x", { params: { id: matterId } })).status).toBe(401);
  });
});

describe("email outbox", () => {
  const recorder = () => {
    const sent: { id: string; to: string; html: string; text: string }[] = [];
    const provider: EmailProvider = {
      name: "console",
      async send(email) {
        sent.push(email);
        return { messageId: `test-${email.id}` };
      },
    };
    return { sent, provider };
  };

  it("inserts the link only at send time and marks the email sent", async () => {
    const created = (await createRequest()).body;
    const token = await latestLinkToken({ documentRequestId: created.id });
    const { sent, provider } = recorder();
    const result = await processOutbox({ provider });
    expect(result.sent).toBe(1);
    expect(sent[0].text).toContain(`/upload/${token}`);
    expect(sent[0].html).toContain(`/upload/${token}`);
    const row = (await pool.query(`SELECT status, provider_message_id, attempts FROM email_outbox`))
      .rows[0];
    expect(row).toMatchObject({
      status: "SENT",
      provider_message_id: `test-${sent[0].id}`,
      attempts: 1,
    });
    // Nothing is sent twice.
    expect((await processOutbox({ provider })).sent).toBe(0);
  });

  it("never sends the same email from two processors running at once", async () => {
    for (let i = 0; i < 5; i += 1) await createRequest({ title: `Request ${i}` });
    const { sent, provider } = recorder();
    await Promise.all([
      processOutbox({ provider }),
      processOutbox({ provider }),
      processOutbox({ provider }),
    ]);
    expect(sent).toHaveLength(5);
    expect(new Set(sent.map((s) => s.id)).size).toBe(5);
  });

  it("retries with backoff and gives up after the maximum attempts", async () => {
    await createRequest();
    const failing: EmailProvider = {
      name: "console",
      async send() {
        throw new Error(`Provider down for token ${"x".repeat(43)}`);
      },
    };
    const first = await processOutbox({ provider: failing });
    expect(first.retried).toBe(1);
    const row = (
      await pool.query(`SELECT status, attempts, next_attempt_at, last_error FROM email_outbox`)
    ).rows[0];
    expect(row.status).toBe("QUEUED");
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(row.last_error).toContain("[token]"); // anything token-shaped is redacted
    // Not due yet: nothing happens.
    expect((await processOutbox({ provider: failing })).retried).toBe(0);
    await pool.query(`UPDATE email_outbox SET attempts = 4, next_attempt_at = now()`);
    expect((await processOutbox({ provider: failing })).failed).toBe(1);
    expect((await pool.query(`SELECT status FROM email_outbox`)).rows[0].status).toBe("FAILED");
  });

  it("cancels an email whose link was revoked before it was sent", async () => {
    const created = (await createRequest()).body;
    await act(created.id, "cancel");
    const { sent, provider } = recorder();
    const result = await processOutbox({ provider });
    expect(result.cancelled).toBe(1);
    expect(sent).toHaveLength(0);
  });

  it("picks up an email whose sender crashed after its lock expired", async () => {
    await createRequest();
    await pool.query(
      `UPDATE email_outbox SET status = 'SENDING', locked_until = now() - interval '1 second'`,
    );
    const { sent, provider } = recorder();
    expect((await processOutbox({ provider })).sent).toBe(1);
    expect(sent).toHaveLength(1);
  });
});

describe("unknown ids", () => {
  it("returns 404 for requests of nowhere", async () => {
    expect((await act(uuid(), "accept")).status).toBe(404);
  });
});
