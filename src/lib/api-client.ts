// Browser-side JSON client for Docket's own API routes (same origin, cookie session).

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/** A relative in-app path that is safe to redirect to after login (no open redirects). */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/dashboard";
  }
  return value.startsWith("/login") ? "/dashboard" : value;
}

type Options = { method?: "GET" | "POST" | "PATCH"; body?: unknown };

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiClientError(
      0,
      "Docket could not be reached. Check your connection and try again.",
    );
  }
  const data = (await response.json().catch(() => null)) as {
    error?: { message?: string; code?: string; fieldErrors?: Record<string, string[]> };
  } | null;
  if (response.status === 401 && !path.startsWith("/api/auth/")) {
    // The session ended (expired, revoked or signed out elsewhere): go back to sign-in.
    const next = window.location.pathname + window.location.search;
    // A full page load on purpose: it discards every cached query of the ended session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/login?next=${encodeURIComponent(next)}`;
  }
  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      data?.error?.message ?? "Something went wrong. Please try again.",
      data?.error?.code,
      data?.error?.fieldErrors,
    );
  }
  return data as T;
}

/** Builds a query string, skipping empty values. */
export function toQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";
