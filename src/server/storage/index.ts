import "server-only";
import path from "node:path";
import { localStorageDriver } from "./local";
import { supabaseStorage } from "./supabase";
import { type ObjectStorage, StorageNotConfiguredError } from "./types";

export { type ObjectStorage, StorageNotConfiguredError } from "./types";

export const DEFAULT_BUCKET = "docket-documents";

/**
 * Chooses the storage driver from the environment:
 *   STORAGE_DRIVER=supabase → Supabase Storage (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
 *   STORAGE_DRIVER=local    → local disk (STORAGE_LOCAL_DIR, default ./.storage)
 *   unset                   → Supabase when its credentials are present; otherwise local disk in
 *                             development, and an error in production (no silent fallback).
 */
export function resolveStorage(
  env: Record<string, string | undefined> = process.env,
): ObjectStorage {
  const hasSupabase = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  const driver =
    env.STORAGE_DRIVER || (hasSupabase ? "supabase" : env.NODE_ENV === "production" ? "" : "local");
  if (driver === "supabase") {
    if (!hasSupabase) {
      throw new StorageNotConfiguredError(
        "Supabase Storage needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY",
      );
    }
    return supabaseStorage({
      url: env.SUPABASE_URL!,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY!,
      bucket: env.SUPABASE_STORAGE_BUCKET || DEFAULT_BUCKET,
    }).storage;
  }
  if (driver === "local") {
    // The local driver reads its folder at runtime only; it must not pull the project into the
    // server bundle's file tracing.
    return localStorageDriver(
      path.resolve(/*turbopackIgnore: true*/ env.STORAGE_LOCAL_DIR || ".storage"),
    );
  }
  throw new StorageNotConfiguredError(
    "Document storage is not configured (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)",
  );
}

let instance: ObjectStorage | undefined;

/** The configured storage, created on first use (builds and CI need no storage credentials). */
export function getStorage(): ObjectStorage {
  instance ??= resolveStorage();
  return instance;
}
