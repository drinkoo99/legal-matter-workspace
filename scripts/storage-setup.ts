/**
 * Creates (if missing) and verifies the private Supabase Storage bucket for documents.
 *   npm run storage:supabase:setup      (reads .env.supabase)
 *
 * 1. Ensures bucket SUPABASE_STORAGE_BUCKET (default "docket-documents") exists, is PRIVATE,
 *    accepts only application/pdf and has a size limit. An existing public bucket is made private.
 * 2. Round trip: uploads a tiny PDF through a signed upload URL (as the browser does), reads it
 *    back through a short-lived signed URL, confirms the public URL is refused, then deletes it.
 * Never prints keys or signed URLs.
 */
import { randomUUID } from "node:crypto";
import { StorageClient } from "@supabase/storage-js";
import { PDFDocument } from "pdf-lib";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucketName = process.env.SUPABASE_STORAGE_BUCKET || "docket-documents";
const maxMb = Number(process.env.MAX_UPLOAD_MB) > 0 ? Number(process.env.MAX_UPLOAD_MB) : 25;

function fail(message: string): never {
  console.error(`FAILED: ${message}`);
  process.exit(1);
}

async function main() {
  if (!url || !key) fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.supabase");
  const base = url.replace(/\/$/, "");
  const storage = new StorageClient(`${base}/storage/v1`, {
    apikey: key,
    Authorization: `Bearer ${key}`,
  });
  const options = {
    public: false,
    allowedMimeTypes: ["application/pdf"],
    fileSizeLimit: `${maxMb}MB`,
  };

  const existing = await storage.getBucket(bucketName);
  if (existing.error) {
    const created = await storage.createBucket(bucketName, options);
    if (created.error) fail(`could not create bucket "${bucketName}": ${created.error.message}`);
    console.log(`Created private bucket "${bucketName}" (PDF only, ${maxMb} MB limit).`);
  } else {
    const updated = await storage.updateBucket(bucketName, options);
    if (updated.error) fail(`could not update bucket settings: ${updated.error.message}`);
    console.log(
      `Bucket "${bucketName}" exists${existing.data.public ? " — it was PUBLIC and is now private" : " and is private"}; PDF only, ${maxMb} MB limit.`,
    );
  }
  const check = await storage.getBucket(bucketName);
  if (check.error || check.data.public) fail("the bucket is not private");

  // Round trip with the same operations the application uses.
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]);
  const bytes = await pdf.save();
  const path = `staging/${randomUUID()}/${randomUUID()}.pdf`;
  const files = storage.from(bucketName);

  const signedUpload = await files.createSignedUploadUrl(path, { upsert: false });
  if (signedUpload.error) fail(`signed upload URL: ${signedUpload.error.message}`);
  const put = await fetch(signedUpload.data.signedUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/pdf", "x-upsert": "false" },
    body: Buffer.from(bytes),
  });
  if (!put.ok) fail(`browser-style upload returned HTTP ${put.status}`);

  const signedRead = await files.createSignedUrl(path, 60);
  if (signedRead.error) fail(`signed read URL: ${signedRead.error.message}`);
  const read = await fetch(signedRead.data.signedUrl);
  const readBytes = new Uint8Array(await read.arrayBuffer());
  if (!read.ok || readBytes.length !== bytes.length)
    fail(`signed read returned HTTP ${read.status}`);

  const publicUrl = `${base}/storage/v1/object/public/${bucketName}/${path}`;
  const publicRead = await fetch(publicUrl);
  if (publicRead.ok) fail("the object is readable WITHOUT a signed URL");

  const removed = await files.remove([path]);
  if (removed.error) fail(`cleanup: ${removed.error.message}`);

  console.log("OK: signed upload, signed download and object removal work.");
  console.log(`OK: unsigned public access is refused (HTTP ${publicRead.status}).`);
}

void main().catch((error) => fail((error as Error).message));
