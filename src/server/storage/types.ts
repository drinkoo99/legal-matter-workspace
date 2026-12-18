/** Private object storage for PDFs. Implementations: Supabase Storage and a local-disk driver. */
export interface ObjectStorage {
  readonly driver: "supabase" | "local";
  /** A URL the browser can PUT the file to, once, without other credentials. Never overwrites. */
  createUploadUrl(key: string): Promise<{ url: string }>;
  /** The object's bytes, or null when it does not exist. */
  read(key: string): Promise<Uint8Array | null>;
  /** Writes a new object. Fails if the key already exists (objects are never overwritten). */
  write(key: string, bytes: Uint8Array): Promise<void>;
  /** Deletes objects; missing keys are ignored. */
  remove(keys: string[]): Promise<void>;
  /** Short-lived URL to read one object; `downloadName` makes the browser save it as a file. */
  createReadUrl(key: string, expiresInSeconds: number, downloadName?: string): Promise<string>;
}

export class StorageNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageNotConfiguredError";
  }
}
