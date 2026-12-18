import { hash } from "@node-rs/argon2";
import { expect } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { pool, uuid } from "./helpers";

// Harness for calling the real route handlers with real Request objects against docket_test.

export const ORIGIN = "http://localhost:3000";
export const ADMIN = {
  email: "eleanor.vance@valehart.example",
  name: "Eleanor Vance",
  password: "integration-test-password",
};

/** Inserts the administrator with an Argon2id hash (low cost: tests only). */
export async function seedAdmin(
  fields: Partial<{ email: string; name: string; password: string }> = {},
): Promise<string> {
  const admin = { ...ADMIN, ...fields };
  const passwordHash = await hash(admin.password, {
    memoryCost: 4096,
    timeCost: 2,
    parallelism: 1,
  });
  const id = uuid();
  await pool.query(
    `INSERT INTO admin_users (id, email, name, password_hash, updated_at) VALUES ($1, $2, $3, $4, now())`,
    [id, admin.email, admin.name, passwordHash],
  );
  return id;
}

type RequestOptions = {
  body?: unknown;
  cookie?: string;
  /** null sends no Origin header. */
  origin?: string | null;
  headers?: Record<string, string>;
};

export function makeRequest(method: string, path: string, options: RequestOptions = {}): Request {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin) headers.set("origin", origin);
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body:
      options.body === undefined
        ? undefined
        : typeof options.body === "string"
          ? options.body
          : JSON.stringify(options.body),
  });
}

type Handler = (request: Request, context: { params: Promise<never> }) => Promise<Response>;

// Response bodies are arbitrary JSON that each test inspects field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiResult = { status: number; body: any; headers: Headers };

/** Calls a route handler and returns status, parsed JSON body and headers. */
export async function call(
  handler: unknown,
  method: string,
  path: string,
  options: RequestOptions & { params?: Record<string, string> } = {},
): Promise<ApiResult> {
  const response = await (handler as Handler)(makeRequest(method, path, options), {
    params: Promise.resolve(options.params ?? {}) as Promise<never>,
  });
  const text = await response.text();
  // No response may ever carry credential material.
  expect(text).not.toMatch(/passwordHash|password_hash|tokenHash|token_hash/);
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
  };
}

/** "name=value" of the session cookie set by a response. */
export function sessionCookieOf(result: ApiResult): string {
  const header = result.headers.get("set-cookie");
  expect(header, "expected a Set-Cookie header").toBeTruthy();
  return header!.split(";")[0];
}

/** Signs in through the real login route and returns the cookie to send with later requests. */
export async function login(
  credentials: { email?: string; password?: string } = {},
  options: RequestOptions = {},
): Promise<string> {
  const result = await call(loginRoute, "POST", "/api/auth/login", {
    ...options,
    body: {
      email: credentials.email ?? ADMIN.email,
      password: credentials.password ?? ADMIN.password,
    },
  });
  expect(result.status).toBe(200);
  return sessionCookieOf(result);
}

/** Activity events of a matter, oldest first. */
export async function activityOf(matterId: string) {
  const { rows } = await pool.query<{
    type: string;
    actor_type: string;
    actor_admin_id: string | null;
    actor_label: string;
    task_id: string | null;
    metadata: Record<string, unknown>;
  }>(
    `SELECT type, actor_type, actor_admin_id, actor_label, task_id, metadata
     FROM activity_events WHERE matter_id = $1 ORDER BY created_at, id`,
    [matterId],
  );
  return rows;
}
