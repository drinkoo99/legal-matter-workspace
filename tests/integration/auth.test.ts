import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { GET as sessionRoute } from "@/app/api/auth/session/route";
import { GET as listClients, POST as createClient } from "@/app/api/clients/route";
import { GET as listMatters } from "@/app/api/matters/route";
import { sha256Hex } from "@/server/auth/crypto";
import { MAX_FAILURES_PER_EMAIL } from "@/server/auth/rate-limit";
import { ADMIN, call, login, seedAdmin, sessionCookieOf } from "./api";
import { pool, resetDatabase } from "./helpers";

let adminId: string;

beforeEach(async () => {
  await resetDatabase();
  adminId = await seedAdmin();
});
afterAll(() => pool.end());

const sessions = async () =>
  (
    await pool.query<{
      id: string;
      token_hash: string;
      revoked_at: Date | null;
      rotated_from_id: string | null;
    }>(`SELECT id, token_hash, revoked_at, rotated_from_id FROM admin_sessions ORDER BY created_at`)
  ).rows;

const tokenOf = (cookie: string) => cookie.split("=")[1];

describe("login", () => {
  it("signs in with valid credentials and sets a secure session cookie", async () => {
    const result = await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: "  Eleanor.Vance@ValeHart.example ", password: ADMIN.password },
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ admin: { id: adminId, name: ADMIN.name, email: ADMIN.email } });

    const setCookie = result.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).toMatch(/Max-Age=\d+/);

    // Only the SHA-256 of the token is stored; the raw token is nowhere in the database.
    const token = tokenOf(sessionCookieOf(result));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [session] = await sessions();
    expect(session.token_hash).toBe(sha256Hex(token));
    const leaked = await pool.query(`SELECT 1 FROM admin_sessions WHERE token_hash = $1`, [token]);
    expect(leaked.rowCount).toBe(0);

    const cookie = sessionCookieOf(result);
    const me = await call(sessionRoute, "GET", "/api/auth/session", { cookie });
    expect(me.status).toBe(200);
    expect(me.body.admin.email).toBe(ADMIN.email);
  });

  it("returns the same generic error for a wrong password and an unknown email", async () => {
    const wrongPassword = await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: ADMIN.email, password: "not-the-password" },
    });
    const unknownEmail = await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: "nobody@valehart.example", password: "not-the-password" },
    });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body.error.message).toBe("The email or password is incorrect.");
    expect(wrongPassword.headers.get("set-cookie")).toBeNull();
    expect(await sessions()).toHaveLength(0);
  });

  it("validates the login form on the server", async () => {
    const result = await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: "not-an-email", password: "" },
    });
    expect(result.status).toBe(422);
    expect(Object.keys(result.body.error.fieldErrors).sort()).toEqual(["email", "password"]);
  });

  it("rotates the session: signing in again revokes the previous session", async () => {
    const first = await login();
    const second = await login({}, { cookie: first });
    expect(second).not.toBe(first);
    const [old, current] = await sessions();
    expect(old.revoked_at).not.toBeNull();
    expect(current.revoked_at).toBeNull();
    expect(current.rotated_from_id).toBe(old.id);
    expect((await call(listMatters, "GET", "/api/matters", { cookie: first })).status).toBe(401);
    expect((await call(listMatters, "GET", "/api/matters", { cookie: second })).status).toBe(200);
  });

  it("records attempts by hashed key only", async () => {
    await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: ADMIN.email, password: "wrong" },
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    const { rows } = await pool.query<{ key_hash: string }>(`SELECT key_hash FROM login_attempts`);
    expect(rows).toHaveLength(2); // one per email, one per IP
    for (const row of rows) {
      expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.key_hash).not.toContain("eleanor");
    }
  });
});

describe("login rate limiting", () => {
  const attempt = (password: string, ip = "198.51.100.7") =>
    call(loginRoute, "POST", "/api/auth/login", {
      body: { email: ADMIN.email, password },
      headers: { "x-forwarded-for": ip },
    });

  it("blocks an email after repeated failures, even with the right password", async () => {
    for (let i = 0; i < MAX_FAILURES_PER_EMAIL; i += 1) {
      expect((await attempt("wrong")).status).toBe(401);
    }
    const blocked = await attempt(ADMIN.password, "198.51.100.8");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("900");
    expect(blocked.body.error.message).toMatch(/Too many sign-in attempts/);
    expect(await sessions()).toHaveLength(0);
  });

  it("starts counting again after a successful login", async () => {
    for (let i = 0; i < MAX_FAILURES_PER_EMAIL - 1; i += 1) await attempt("wrong");
    expect((await attempt(ADMIN.password)).status).toBe(200);
    for (let i = 0; i < MAX_FAILURES_PER_EMAIL - 1; i += 1) {
      expect((await attempt("wrong")).status).toBe(401);
    }
    expect((await attempt(ADMIN.password)).status).toBe(200);
  });

  it("ignores failures older than the window", async () => {
    for (let i = 0; i < MAX_FAILURES_PER_EMAIL; i += 1) await attempt("wrong");
    await pool.query(`UPDATE login_attempts SET attempted_at = now() - interval '16 minutes'`);
    expect((await attempt(ADMIN.password)).status).toBe(200);
  });
});

describe("session validation", () => {
  it("rejects requests without a session, or with an unknown or malformed token", async () => {
    expect((await call(listMatters, "GET", "/api/matters")).status).toBe(401);
    const unknown = `docket_session=${"a".repeat(43)}`;
    expect((await call(listMatters, "GET", "/api/matters", { cookie: unknown })).status).toBe(401);
    const malformed = "docket_session=' OR 1=1 --";
    expect((await call(listMatters, "GET", "/api/matters", { cookie: malformed })).status).toBe(
      401,
    );
  });

  it("rejects an expired session", async () => {
    const cookie = await login();
    await pool.query(
      `UPDATE admin_sessions SET created_at = now() - interval '8 days',
         last_seen_at = now() - interval '8 days', expires_at = now() - interval '1 day'`,
    );
    expect((await call(listMatters, "GET", "/api/matters", { cookie })).status).toBe(401);
  });

  it("rejects a session that has been idle too long", async () => {
    const cookie = await login();
    await pool.query(
      `UPDATE admin_sessions SET created_at = now() - interval '13 hours',
         last_seen_at = now() - interval '13 hours', idle_expires_at = now() - interval '1 hour'`,
    );
    expect((await call(listMatters, "GET", "/api/matters", { cookie })).status).toBe(401);
  });

  it("rejects a revoked session", async () => {
    const cookie = await login();
    await pool.query(`UPDATE admin_sessions SET revoked_at = now()`);
    const result = await call(listMatters, "GET", "/api/matters", { cookie });
    expect(result.status).toBe(401);
    expect(result.body.error.code).toBe("unauthenticated");
  });

  it("slides the idle deadline forward on use, never past the absolute expiry", async () => {
    const cookie = await login();
    await pool.query(
      `UPDATE admin_sessions SET last_seen_at = now() - interval '5 minutes',
         idle_expires_at = now() + interval '1 hour'`,
    );
    expect((await call(listMatters, "GET", "/api/matters", { cookie })).status).toBe(200);
    const { rows } = await pool.query<{ idle: Date; abs: Date }>(
      `SELECT idle_expires_at AS idle, expires_at AS abs FROM admin_sessions`,
    );
    expect(rows[0].idle.getTime()).toBeGreaterThan(Date.now() + 11 * 3600_000);
    expect(rows[0].idle.getTime()).toBeLessThanOrEqual(rows[0].abs.getTime());
  });
});

describe("logout", () => {
  it("revokes the session, clears the cookie, and the old cookie stops working", async () => {
    const cookie = await login();
    const result = await call(logoutRoute, "POST", "/api/auth/logout", { cookie });
    expect(result.status).toBe(200);
    expect(result.headers.get("set-cookie")).toMatch(/docket_session=;.*Max-Age=0/);
    const [session] = await sessions();
    expect(session.revoked_at).not.toBeNull();
    expect((await call(listMatters, "GET", "/api/matters", { cookie })).status).toBe(401);
    expect((await call(sessionRoute, "GET", "/api/auth/session", { cookie })).status).toBe(401);
  });

  it("refuses a cross-site logout", async () => {
    const cookie = await login();
    const result = await call(logoutRoute, "POST", "/api/auth/logout", {
      cookie,
      origin: "https://evil.example",
    });
    expect(result.status).toBe(403);
    expect((await sessions())[0].revoked_at).toBeNull();
  });
});

describe("CSRF and request checks", () => {
  const client = {
    name: "Csrf Ltd.",
    contactName: "A. Person",
    contactTitle: "",
    email: "a@csrf.example",
    phone: "",
    address: "",
  };

  it("rejects state-changing requests from another origin", async () => {
    const cookie = await login();
    const result = await call(createClient, "POST", "/api/clients", {
      cookie,
      body: client,
      origin: "https://evil.example",
    });
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe("forbidden_origin");
    expect((await pool.query(`SELECT 1 FROM clients`)).rowCount).toBe(0);
  });

  it("rejects state-changing requests without Origin unless Fetch Metadata says same-origin", async () => {
    const cookie = await login();
    const bare = await call(createClient, "POST", "/api/clients", {
      cookie,
      body: client,
      origin: null,
    });
    expect(bare.status).toBe(403);
    const sameOrigin = await call(createClient, "POST", "/api/clients", {
      cookie,
      body: client,
      origin: null,
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(sameOrigin.status).toBe(201);
  });

  it("rejects a cross-site login (login CSRF)", async () => {
    const result = await call(loginRoute, "POST", "/api/auth/login", {
      body: { email: ADMIN.email, password: ADMIN.password },
      origin: "https://evil.example",
    });
    expect(result.status).toBe(403);
    expect(await sessions()).toHaveLength(0);
  });

  it("accepts only JSON bodies (a cross-site form post cannot be parsed)", async () => {
    const cookie = await login();
    const form = await call(createClient, "POST", "/api/clients", {
      cookie,
      body: "name=Form+Ltd",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(form.status).toBe(415);
    const broken = await call(createClient, "POST", "/api/clients", { cookie, body: "{not json" });
    expect(broken.status).toBe(400);
  });

  it("requires authentication on every admin endpoint independently", async () => {
    const results = await Promise.all([
      call(listClients, "GET", "/api/clients"),
      call(createClient, "POST", "/api/clients", { body: client }),
      call(listMatters, "GET", "/api/matters"),
      call(sessionRoute, "GET", "/api/auth/session"),
    ]);
    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401]);
  });
});
