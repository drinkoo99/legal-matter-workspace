import { describe, expect, it } from "vitest";
import { uploadFinalizeSchema, uploadRequestSchema } from "@/lib/validation";
import { inspectPdf, PdfRejectedError, sha256Hex } from "@/server/pdf/inspect";
import { resolveStorage, StorageNotConfiguredError } from "@/server/storage";
import { isStorageKey, sanitizeFileName, stagingKey, versionKey } from "@/server/storage/keys";
import { signGrant, verifyGrant } from "@/server/storage/local-token";
import { makeEncryptedPdf, makePdf } from "../support/pdf";

const MB = 1024 * 1024;
const id = () => crypto.randomUUID();

describe("inspectPdf", () => {
  it("accepts a valid PDF and reports its pages and SHA-256", async () => {
    const bytes = await makePdf(3);
    await expect(inspectPdf(bytes, MB)).resolves.toEqual({
      pageCount: 3,
      sha256: sha256Hex(bytes),
    });
  });

  const rejects = (bytes: Uint8Array, message: RegExp, max = MB) =>
    expect(inspectPdf(bytes, max)).rejects.toThrow(message);

  it("rejects empty and oversized files", async () => {
    await rejects(new Uint8Array(), /empty/);
    await rejects(await makePdf(), /larger than 0 MB/, 100);
  });

  it("rejects files without the %PDF- signature, whatever their name or type", async () => {
    await rejects(new TextEncoder().encode("PK\u0003\u0004 a zip file"), /not a PDF/);
    await rejects(new TextEncoder().encode(" %PDF-1.7 leading space"), /not a PDF/);
  });

  it("rejects damaged and password-protected PDFs", async () => {
    await rejects(new TextEncoder().encode("%PDF-1.7\ntruncated"), /damaged/);
    await rejects(await makeEncryptedPdf(), /Password-protected/);
  });

  it("uses a dedicated error type with a user-safe message", async () => {
    const error = await inspectPdf(new Uint8Array([1, 2, 3]), MB).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfRejectedError);
  });
});

describe("sha256Hex", () => {
  it("hashes bytes as lowercase hex", () => {
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("storage keys", () => {
  it("are built from UUIDs only, by matter, document and version", () => {
    const [m, d, v, u] = [id(), id(), id(), id()];
    expect(versionKey(m, d, v)).toBe(`matters/${m}/documents/${d}/${v}.pdf`);
    expect(stagingKey(m, u)).toBe(`staging/${m}/${u}.pdf`);
    expect(isStorageKey(versionKey(m, d, v))).toBe(true);
    expect(isStorageKey(stagingKey(m, u))).toBe(true);
  });

  it("reject anything else, including traversal", () => {
    const m = id();
    for (const key of [
      `matters/${m}/../../etc/passwd`,
      `staging/${m}/x.pdf`,
      `/staging/${m}/${id()}.pdf`,
      `staging/${m}/${id()}.exe`,
      "",
    ]) {
      expect(isStorageKey(key)).toBe(false);
    }
  });

  it("sanitises displayed file names", () => {
    expect(sanitizeFileName('../a\\b/"c"\u0007.pdf')).toBe(".._a_b__c__.pdf");
    expect(sanitizeFileName("   ")).toBe("document.pdf");
  });
});

describe("local signed tokens", () => {
  const key = versionKey(id(), id(), id());

  it("round-trip an unexpired grant", () => {
    const grant = { key, op: "get" as const, exp: Date.now() + 60_000, name: "a.pdf" };
    expect(verifyGrant(signGrant(grant))).toEqual(grant);
  });

  it("refuse expired, tampered and malformed tokens", () => {
    const expired = signGrant({ key, op: "get", exp: Date.now() - 1 });
    expect(verifyGrant(expired)).toBeNull();
    const valid = signGrant({ key, op: "put", exp: Date.now() + 60_000 });
    const [payload, signature] = valid.split(".");
    const forged = Buffer.from(
      JSON.stringify({ key, op: "get", exp: Date.now() + 60_000 }),
    ).toString("base64url");
    expect(verifyGrant(`${forged}.${signature}`)).toBeNull();
    expect(verifyGrant(`${payload}.`)).toBeNull();
    expect(verifyGrant("not-a-token")).toBeNull();
    expect(verifyGrant(`${valid}.extra`)).toBeNull();
  });

  it("expire at the given time", () => {
    const token = signGrant({ key, op: "get", exp: 1_000 });
    expect(verifyGrant(token, 999)).not.toBeNull();
    expect(verifyGrant(token, 1_000)).toBeNull();
  });
});

describe("storage driver selection", () => {
  it("uses Supabase when its credentials are present", () => {
    const storage = resolveStorage({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-key",
    });
    expect(storage.driver).toBe("supabase");
  });

  it("falls back to local disk in development only", () => {
    expect(resolveStorage({ NODE_ENV: "development" }).driver).toBe("local");
    expect(() => resolveStorage({ NODE_ENV: "production" })).toThrow(StorageNotConfiguredError);
  });

  it("honours an explicit driver and refuses Supabase without credentials", () => {
    expect(resolveStorage({ NODE_ENV: "production", STORAGE_DRIVER: "local" }).driver).toBe(
      "local",
    );
    expect(() => resolveStorage({ STORAGE_DRIVER: "supabase" })).toThrow(/SUPABASE_URL/);
  });
});

describe("upload schemas", () => {
  const valid = { fileName: "Lease.PDF", sizeBytes: 1200, contentType: "application/pdf" };

  it("accept a PDF declaration, optionally for an existing document", () => {
    expect(uploadRequestSchema.safeParse(valid).success).toBe(true);
    expect(uploadRequestSchema.safeParse({ ...valid, documentId: id() }).success).toBe(true);
  });

  it("refuse other types, names, empty files and bad ids", () => {
    for (const change of [
      { contentType: "image/png" },
      { fileName: "lease.docx" },
      { sizeBytes: 0 },
      { sizeBytes: 1.5 },
      { documentId: "../x" },
    ]) {
      expect(uploadRequestSchema.safeParse({ ...valid, ...change }).success).toBe(false);
    }
  });

  it("limit the finalise fields", () => {
    expect(uploadFinalizeSchema.safeParse({ category: "LEASE" }).success).toBe(true);
    expect(uploadFinalizeSchema.safeParse({ category: "MEMO" }).success).toBe(false);
    expect(uploadFinalizeSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
  });
});
