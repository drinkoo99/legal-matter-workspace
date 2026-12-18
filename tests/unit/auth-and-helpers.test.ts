import { describe, expect, it } from "vitest";
import { activityTone, describeActivity } from "@/lib/activity-text";
import { safeNextPath, toQuery } from "@/lib/api-client";
import { addDays, daysBetween, isValidIsoDay, todayIso } from "@/lib/dates";
import { formatDay } from "@/lib/format";
import {
  clearedSessionCookie,
  readSessionToken,
  SESSION_COOKIE,
  sessionCookie,
} from "@/server/auth/cookies";
import { generateToken, sha256Hex } from "@/server/auth/crypto";
import { loginKeyHashes } from "@/server/auth/login-keys";

describe("session tokens", () => {
  it("generates 256-bit URL-safe tokens that are unique", () => {
    const tokens = new Set(Array.from({ length: 200 }, generateToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("hashes with SHA-256 as lowercase hex", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("session cookie", () => {
  it("is HttpOnly, SameSite=Lax, path-wide and expires with the session", () => {
    const token = generateToken();
    const cookie = sessionCookie(token, new Date(Date.now() + 3600_000));
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=${token}; `));
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(Number(cookie.match(/Max-Age=(\d+)/)![1])).toBeGreaterThan(3590);
    // Outside production (tests, local http) the Secure flag and __Host- prefix are not used.
    expect(cookie).not.toContain("Secure");
  });

  it("clears the cookie with Max-Age=0", () => {
    expect(clearedSessionCookie()).toMatch(/^docket_session=; .*Max-Age=0/);
  });

  it("reads only a well-formed token from the Cookie header", () => {
    const token = generateToken();
    expect(readSessionToken(`theme=dark; ${SESSION_COOKIE}=${token}; other=1`)).toBe(token);
    expect(readSessionToken(null)).toBeUndefined();
    expect(readSessionToken("other=1")).toBeUndefined();
    expect(readSessionToken(`${SESSION_COOKIE}=short`)).toBeUndefined();
    expect(readSessionToken(`${SESSION_COOKIE}=${"a".repeat(42)}'`)).toBeUndefined();
  });
});

describe("login rate-limit keys", () => {
  it("normalises the email and never stores it in clear", () => {
    const a = loginKeyHashes({ email: " Eleanor@ValeHart.example", ip: "203.0.113.5" });
    const b = loginKeyHashes({ email: "eleanor@valehart.example", ip: null });
    expect(a.email).toBe(b.email);
    expect(a.email).toMatch(/^[0-9a-f]{64}$/);
    expect(a.ip).not.toBe(a.email);
    expect(b.ip).toBeNull();
  });
});

describe("safeNextPath (post-login redirect)", () => {
  it("allows in-app paths only", () => {
    expect(safeNextPath("/matters?status=OPEN")).toBe("/matters?status=OPEN");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("https://evil.example")).toBe("/dashboard");
    expect(safeNextPath("//evil.example")).toBe("/dashboard");
    expect(safeNextPath("/\\evil.example")).toBe("/dashboard");
    expect(safeNextPath("/login?next=/x")).toBe("/dashboard");
  });
});

describe("toQuery", () => {
  it("skips empty values", () => {
    expect(toQuery({ q: "lease", status: undefined, page: 2, archived: "" })).toBe(
      "?q=lease&page=2",
    );
    expect(toQuery({})).toBe("");
  });
});

describe("calendar days", () => {
  it("validates real days only", () => {
    expect(isValidIsoDay("2028-02-29")).toBe(true);
    expect(isValidIsoDay("2026-02-29")).toBe(false);
    expect(isValidIsoDay("2026-1-01")).toBe(false);
  });

  it("does arithmetic across month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2026-12-18", "2026-12-22")).toBe(4);
    expect(daysBetween("2026-12-22", "2026-12-18")).toBe(-4);
  });

  it("uses the firm's time zone for today", () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Pristina (UTC+1).
    expect(todayIso(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });

  it("formats a DATE value without shifting the day", () => {
    expect(formatDay("2026-12-22")).toBe("22 Dec 2026");
  });
});

describe("activity text", () => {
  const event = (type: string, metadata: Record<string, unknown> = {}, task?: string) => ({
    type,
    actorLabel: "Eleanor Vance",
    metadata,
    task: task ? { title: task } : null,
  });

  it("describes each workspace event", () => {
    expect(describeActivity(event("MATTER_CREATED"))).toBe("Matter opened by Eleanor Vance");
    expect(
      describeActivity(
        event("MATTER_UPDATED", { changes: ["status"], status: { from: "OPEN", to: "ON_HOLD" } }),
      ),
    ).toBe("Eleanor Vance set the status to On hold");
    expect(describeActivity(event("MATTER_UPDATED", { changes: ["title", "keyDates"] }))).toBe(
      "Eleanor Vance updated the title and key dates",
    );
    expect(describeActivity(event("MATTER_UPDATED", { restored: true }))).toBe(
      "Matter restored by Eleanor Vance",
    );
    expect(describeActivity(event("TASK_COMPLETED", {}, "Check authority"))).toBe(
      "Eleanor Vance completed “Check authority”",
    );
    expect(describeActivity(event("NOTE_ADDED"))).toBe("Eleanor Vance added an internal note");
  });

  it("marks attention and progress", () => {
    expect(activityTone("TASK_COMPLETED")).toBe("progress");
    expect(activityTone("MATTER_ARCHIVED")).toBe("attention");
    expect(activityTone("NOTE_ADDED")).toBe("neutral");
  });
});
