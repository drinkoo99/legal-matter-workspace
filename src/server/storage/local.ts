import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertStorageKey } from "./keys";
import { signGrant } from "./local-token";
import type { ObjectStorage } from "./types";

/** Signed upload URLs of the local driver stay valid as long as an upload session. */
export const LOCAL_UPLOAD_URL_SECONDS = 15 * 60;

/**
 * Local-disk driver for development, CI and end-to-end tests: same contract as Supabase Storage
 * (signed, expiring, single-object URLs served by /api/storage/local), files under
 * STORAGE_LOCAL_DIR. Not for production hosting (serverless disks are ephemeral).
 */
export function localStorageDriver(root: string): ObjectStorage {
  const fileOf = (key: string) => {
    assertStorageKey(key);
    return path.join(root, ...key.split("/"));
  };
  const urlFor = (token: string) => `/api/storage/local?token=${encodeURIComponent(token)}`;

  return {
    driver: "local",
    async createUploadUrl(key) {
      assertStorageKey(key);
      const exp = Date.now() + LOCAL_UPLOAD_URL_SECONDS * 1000;
      return { url: urlFor(signGrant({ key, op: "put", exp })) };
    },
    async read(key) {
      try {
        return new Uint8Array(await readFile(fileOf(key)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async write(key, bytes) {
      const file = fileOf(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes, { flag: "wx" }); // "wx": fail if it exists
    },
    async remove(keys) {
      await Promise.all(keys.map((key) => rm(fileOf(key), { force: true })));
    },
    async createReadUrl(key, expiresInSeconds, downloadName) {
      assertStorageKey(key);
      const exp = Date.now() + expiresInSeconds * 1000;
      return urlFor(signGrant({ key, op: "get", exp, name: downloadName }));
    },
  };
}
