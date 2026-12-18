import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { MAX_SIGNATURE_BYTES, type SignatureField } from "@/lib/signing";
import { PdfRejectedError } from "./inspect";

// ───────── Signature image ─────────

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Decodes and checks a signature PNG: signature bytes, IHDR dimensions and size limit. */
export function validateSignaturePng(dataUrl: string): Uint8Array {
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (bytes.length > MAX_SIGNATURE_BYTES)
    throw new PdfRejectedError("The signature image is too large.");
  if (bytes.length < 33 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) {
    throw new PdfRejectedError("The signature must be a PNG image.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = String.fromCharCode(...bytes.subarray(12, 16));
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (chunk !== "IHDR" || width < 20 || height < 10 || width > 3000 || height > 1500) {
    throw new PdfRejectedError("The signature image has an invalid size.");
  }
  return bytes;
}

// ───────── Coordinates ─────────

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Converts a top-left fractional field into PDF user-space points on that page. The fractions are
 * of the crop box (the area viewers show), whose origin is bottom-left:
 *   x = cropX + fx·W        y = cropY + H − (fy + fh)·H
 * Rotated pages are refused: their on-screen and PDF axes differ, and silently stamping in the
 * wrong place is worse than asking for an unrotated file.
 */
export function fieldToPdfRect(
  page: { crop: Rect; rotation: number },
  field: Omit<SignatureField, "page">,
): Rect {
  if (((page.rotation % 360) + 360) % 360 !== 0) {
    throw new PdfRejectedError(
      "This page is rotated. Please upload an unrotated PDF to place a signature on it.",
    );
  }
  const { x: cx, y: cy, width: W, height: H } = page.crop;
  return {
    x: cx + field.x * W,
    y: cy + H - (field.y + field.height) * H,
    width: field.width * W,
    height: field.height * H,
  };
}

const pageGeometry = (page: PDFPage) => ({
  crop: page.getCropBox(),
  rotation: page.getRotation().angle,
});

/** Checks that a field can be stamped on this PDF (the page exists and is not rotated). */
export async function assertFieldFits(pdf: Uint8Array, field: SignatureField): Promise<number> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  const pages = document.getPages();
  if (field.page < 1 || field.page > pages.length) {
    throw new PdfRejectedError(
      `The document has ${pages.length} page${pages.length === 1 ? "" : "s"}.`,
    );
  }
  fieldToPdfRect(pageGeometry(pages[field.page - 1]), field);
  return pages.length;
}

// ───────── Stamping ─────────

export type SigningEvidence = {
  documentTitle: string;
  fileName: string;
  versionNumber: number;
  matterReference: string;
  signerName: string;
  signerRole: "Client" | "Administrator";
  signerEmail: string | null;
  method: "TYPED" | "DRAWN";
  signedAt: Date;
  ip: string;
  userAgent: string;
  consentText: string;
  sourceSha256: string;
  signatureImageSha256: string;
  requestId: string;
};

/** Text in the standard fonts' WinAnsi encoding: characters it cannot encode become "?". */
function safeText(font: PDFFont, text: string): string {
  return Array.from(text)
    .map((ch) => {
      try {
        font.encodeText(ch);
        return ch;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of safeText(font, text).split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) line = candidate;
    else {
      if (line) lines.push(line);
      // Very long tokens (hashes) are broken by width.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth) {
        let cut = rest.length;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const formatUtc = (date: Date) =>
  date
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, " UTC");

/**
 * Produces the signed PDF: the original pages untouched except for the signature drawn inside its
 * field (image fitted, with a one-line caption), plus an appended signature certificate page.
 * The SHA-256 of the returned bytes is the signed version's hash.
 */
export async function stampSignature(
  source: Uint8Array,
  field: SignatureField,
  signaturePng: Uint8Array,
  evidence: SigningEvidence,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(source, { updateMetadata: false });
  const pages = document.getPages();
  if (field.page < 1 || field.page > pages.length)
    throw new PdfRejectedError("The signature page does not exist.");
  const page = pages[field.page - 1];
  const rect = fieldToPdfRect(pageGeometry(page), field);
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const image = await document.embedPng(signaturePng);

  // Signature image in the upper part of the field, caption in the lower part.
  const captionSize = Math.max(4.5, Math.min(7, rect.height * 0.16));
  const captionHeight = captionSize * 1.6;
  const imageBox = {
    ...rect,
    y: rect.y + captionHeight,
    height: Math.max(rect.height - captionHeight, 1),
  };
  const scale = Math.min(imageBox.width / image.width, imageBox.height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, {
    x: imageBox.x + (imageBox.width - drawWidth) / 2,
    y: imageBox.y + (imageBox.height - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight,
  });
  page.drawLine({
    start: { x: rect.x, y: rect.y + captionHeight - 1 },
    end: { x: rect.x + rect.width, y: rect.y + captionHeight - 1 },
    thickness: 0.5,
    color: rgb(0.44, 0.47, 0.52),
  });
  const full = safeText(
    font,
    `Signed electronically by ${evidence.signerName} · ${formatUtc(evidence.signedAt)}`,
  );
  let caption = full;
  while (caption.length > 4 && font.widthOfTextAtSize(caption, captionSize) > rect.width) {
    caption = `${full.slice(0, caption.length - 2).trimEnd()}…`;
  }
  page.drawText(caption, {
    x: rect.x,
    y: rect.y + captionSize * 0.3,
    size: captionSize,
    font,
    color: rgb(0.29, 0.33, 0.4),
  });

  // Certificate page (A4).
  const certificate = document.addPage([595.28, 841.89]);
  const navy = rgb(0.067, 0.11, 0.176);
  const slate = rgb(0.29, 0.33, 0.4);
  const teal = rgb(0.05, 0.36, 0.34);
  let y = 780;
  certificate.drawText("Vale & Hart LLP", { x: 56, y, size: 11, font, color: slate });
  y -= 30;
  certificate.drawText("Signature certificate", { x: 56, y, size: 22, font: bold, color: navy });
  y -= 14;
  certificate.drawLine({ start: { x: 56, y }, end: { x: 539, y }, thickness: 1, color: teal });
  y -= 26;
  const rows: [string, string][] = [
    ["Document", `${evidence.documentTitle} (version ${evidence.versionNumber})`],
    ["File", evidence.fileName],
    ["Matter", evidence.matterReference],
    ["Signer", `${evidence.signerName} — ${evidence.signerRole}`],
    ["Email", evidence.signerEmail ?? "—"],
    ["Method", evidence.method === "DRAWN" ? "Drawn signature" : "Typed signature"],
    ["Signed at", formatUtc(evidence.signedAt)],
    ["Signature placed", `Page ${field.page} of ${pages.length}`],
    ["IP address", evidence.ip],
    ["Browser", evidence.userAgent],
    ["Consent", evidence.consentText],
    ["Original file SHA-256", evidence.sourceSha256],
    ["Signature image SHA-256", evidence.signatureImageSha256],
    ["Signature request", evidence.requestId],
  ];
  for (const [label, value] of rows) {
    certificate.drawText(label, { x: 56, y, size: 9, font: bold, color: slate });
    const lines = wrap(font, value, 10, 330);
    lines.forEach((line, i) => {
      certificate.drawText(line, { x: 210, y: y - i * 14, size: 10, font, color: navy });
    });
    y -= Math.max(1, lines.length) * 14 + 10;
  }
  y -= 10;
  for (const line of wrap(
    font,
    "The original pages are reproduced unchanged except for the signature in its field. Docket records the SHA-256 of this signed file at the moment of signing; any later change to the file changes that hash.",
    8.5,
    483,
  )) {
    certificate.drawText(line, { x: 56, y, size: 8.5, font, color: slate });
    y -= 12;
  }
  return document.save();
}
