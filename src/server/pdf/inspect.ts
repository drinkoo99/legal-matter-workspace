import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";

export const PDF_MIME_TYPE = "application/pdf";

/** A file that is not an acceptable PDF. The message is safe to show to the user. */
export class PdfRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfRejectedError";
  }
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const MB = 1024 * 1024;

/**
 * Validates the actual bytes of an uploaded file (never the name or declared type alone):
 * size limit, the %PDF- signature, a full parse, no encryption, at least one page.
 * Returns the page count and the SHA-256 of exactly these bytes.
 */
export async function inspectPdf(
  bytes: Uint8Array,
  maxBytes: number,
): Promise<{ pageCount: number; sha256: string }> {
  if (bytes.length === 0) throw new PdfRejectedError("The file is empty.");
  if (bytes.length > maxBytes) {
    throw new PdfRejectedError(`The file is larger than ${Math.floor(maxBytes / MB)} MB.`);
  }
  const header = Buffer.from(bytes.subarray(0, 5)).toString("latin1");
  if (header !== "%PDF-") throw new PdfRejectedError("The file is not a PDF.");

  // Encrypted PDFs declare an /Encrypt dictionary in their trailer (or cross-reference stream).
  // Detected from the bytes themselves rather than from a parser's error type.
  if (/\/Encrypt\s*(\d+\s+\d+\s+R|<<)/.test(Buffer.from(bytes).toString("latin1"))) {
    throw new PdfRejectedError("Password-protected PDFs cannot be accepted.");
  }

  let pageCount: number;
  try {
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    pageCount = document.getPageCount();
  } catch (error) {
    if ((error as Error).name === "EncryptedPDFError") {
      throw new PdfRejectedError("Password-protected PDFs cannot be accepted.");
    }
    throw new PdfRejectedError("The PDF is damaged or could not be read.");
  }
  if (pageCount < 1) throw new PdfRejectedError("The PDF has no pages.");
  return { pageCount, sha256: sha256Hex(bytes) };
}
