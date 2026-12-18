import "server-only";
import { z, type ZodType } from "zod";

/** An error with a safe, user-facing message and an HTTP status. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = "error",
    readonly fieldErrors?: Record<string, string[]>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const notFound = (what: string) => new ApiError(404, `${what} not found`, "not_found");
export const conflict = (message: string) => new ApiError(409, message, "conflict");

export type ApiErrorBody = {
  error: { message: string; code: string; fieldErrors?: Record<string, string[]> };
};

export function json<T>(data: T, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(data, { ...init, headers });
}

function errorResponse(error: ApiError): Response {
  const body: ApiErrorBody = {
    error: { message: error.message, code: error.code, fieldErrors: error.fieldErrors },
  };
  return json(body, { status: error.status, headers: error.headers });
}

function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

/** Converts thrown errors into JSON responses. Unexpected errors are logged without request data. */
export function toErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) return errorResponse(error);
  if (error instanceof z.ZodError) {
    return errorResponse(
      new ApiError(422, "Some fields are invalid", "validation_error", fieldErrorsOf(error)),
    );
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "P2025") return errorResponse(notFound("Record"));
  console.error("Unhandled API error:", error instanceof Error ? error.message : error);
  return errorResponse(new ApiError(500, "Something went wrong. Please try again.", "internal"));
}

/** Parses a JSON request body with a schema. Only `application/json` bodies are accepted. */
export async function readJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "Expected a JSON request body", "unsupported_media_type");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "The request body is not valid JSON", "bad_request");
  }
  return schema.parse(body);
}

/** Parses the query string with a schema. */
export function readQuery<T>(request: Request, schema: ZodType<T>): T {
  const params = new URL(request.url).searchParams;
  const values: Record<string, string> = {};
  for (const [key, value] of params) if (value !== "") values[key] = value;
  return schema.parse(values);
}
