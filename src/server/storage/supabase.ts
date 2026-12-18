import "server-only";
import { StorageClient } from "@supabase/storage-js";
import { assertStorageKey } from "./keys";
import type { ObjectStorage } from "./types";

/**
 * Supabase Storage driver. Uses the service-role (secret) key, which bypasses storage policies,
 * so it lives only on the server. The bucket must be private; files are only ever reached
 * through short-lived signed URLs issued after the admin's request was authorised.
 */
export function supabaseStorage(options: { url: string; serviceKey: string; bucket: string }) {
  const client = new StorageClient(`${options.url.replace(/\/$/, "")}/storage/v1`, {
    apikey: options.serviceKey,
    Authorization: `Bearer ${options.serviceKey}`,
  });
  const bucket = () => client.from(options.bucket);
  const fail = (action: string, error: { message: string }) =>
    new Error(`Storage ${action} failed: ${error.message}`);

  const storage: ObjectStorage = {
    driver: "supabase",
    async createUploadUrl(key) {
      assertStorageKey(key);
      // upsert:false — the signed URL cannot replace an existing object.
      const { data, error } = await bucket().createSignedUploadUrl(key, { upsert: false });
      if (error) throw fail("upload URL", error);
      return { url: data.signedUrl };
    },
    async read(key) {
      assertStorageKey(key);
      const { data, error } = await bucket().download(key);
      if (error) {
        const status = (error as { status?: number; statusCode?: string }).status;
        if (status === 400 || status === 404 || /not found/i.test(error.message)) return null;
        throw fail("read", error);
      }
      return new Uint8Array(await data.arrayBuffer());
    },
    async write(key, bytes) {
      assertStorageKey(key);
      const { error } = await bucket().upload(key, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      if (error) throw fail("write", error);
    },
    async remove(keys) {
      if (keys.length === 0) return;
      keys.forEach(assertStorageKey);
      const { error } = await bucket().remove(keys);
      if (error) throw fail("remove", error);
    },
    async createReadUrl(key, expiresInSeconds, downloadName) {
      assertStorageKey(key);
      const { data, error } = await bucket().createSignedUrl(key, expiresInSeconds, {
        download: downloadName ?? false,
      });
      if (error) throw fail("signed URL", error);
      return data.signedUrl;
    },
  };
  return { storage, client };
}
