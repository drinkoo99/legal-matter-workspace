import { inflateSync } from "node:zlib";
import { degrees, PDFArray, PDFDocument, PDFName, PDFRawStream, type PDFRef } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  clampField,
  CONSENT_TEXT,
  signatureFieldSchema,
  signatureInputSchema,
} from "@/lib/signing";
import { PdfRejectedError } from "@/server/pdf/inspect";
import {
  assertFieldFits,
  fieldToPdfRect,
  stampSignature,
  validateSignaturePng,
} from "@/server/pdf/signature";
import { makePdf } from "../support/pdf";
import { makePng, pngDataUrl } from "../support/png";

const field = { x: 0.1, y: 0.1, width: 0.3, height: 0.1 };

describe("field coordinates", () => {
  it("maps a top-left fraction to PDF points (US Letter)", () => {
    const rect = fieldToPdfRect(
      { crop: { x: 0, y: 0, width: 612, height: 792 }, rotation: 0 },
      field,
    );
    expect(rect.x).toBeCloseTo(61.2);
    expect(rect.y).toBeCloseTo(792 - 0.2 * 792); // bottom edge of the field
    expect(rect.width).toBeCloseTo(183.6);
    expect(rect.height).toBeCloseTo(79.2);
  });

  it("works for A4 and accounts for a crop box offset", () => {
    const a4 = fieldToPdfRect(
      { crop: { x: 0, y: 0, width: 595.28, height: 841.89 }, rotation: 0 },
      field,
    );
    expect(a4.width).toBeCloseTo(178.584);
    const cropped = fieldToPdfRect(
      { crop: { x: 20, y: 30, width: 500, height: 700 }, rotation: 0 },
      field,
    );
    expect(cropped.x).toBeCloseTo(20 + 50);
    expect(cropped.y).toBeCloseTo(30 + 700 - 0.2 * 700);
  });

  it("places a field at the bottom-right corner exactly on the page edge", () => {
    const rect = fieldToPdfRect(
      { crop: { x: 0, y: 0, width: 600, height: 800 }, rotation: 0 },
      { x: 0.7, y: 0.9, width: 0.3, height: 0.1 },
    );
    expect(rect.x + rect.width).toBeCloseTo(600);
    expect(rect.y).toBeCloseTo(0);
  });

  it("refuses rotated pages (and accepts full turns)", () => {
    for (const rotation of [90, 180, 270, -90]) {
      expect(() =>
        fieldToPdfRect({ crop: { x: 0, y: 0, width: 1, height: 1 }, rotation }, field),
      ).toThrow(PdfRejectedError);
    }
    expect(() =>
      fieldToPdfRect({ crop: { x: 0, y: 0, width: 1, height: 1 }, rotation: 360 }, field),
    ).not.toThrow();
  });

  it("validates field bounds and keeps dragged fields inside the page", () => {
    expect(signatureFieldSchema.safeParse({ page: 1, ...field }).success).toBe(true);
    expect(signatureFieldSchema.safeParse({ page: 1, ...field, x: 0.8 }).success).toBe(false);
    expect(signatureFieldSchema.safeParse({ page: 1, ...field, width: 0.01 }).success).toBe(false);
    expect(signatureFieldSchema.safeParse({ page: 0, ...field }).success).toBe(false);
    expect(clampField({ page: 1, x: 0.95, y: -0.2, width: 0.3, height: 0.1 })).toEqual({
      page: 1,
      x: 0.7,
      y: 0,
      width: 0.3,
      height: 0.1,
    });
  });

  it("checks the page exists and is not rotated", async () => {
    const pdf = await makePdf(2);
    await expect(assertFieldFits(pdf, { page: 2, ...field })).resolves.toBe(2);
    await expect(assertFieldFits(pdf, { page: 3, ...field })).rejects.toThrow(/2 pages/);
    const rotated = await PDFDocument.load(pdf);
    rotated.getPage(0).setRotation(degrees(90));
    await expect(assertFieldFits(await rotated.save(), { page: 1, ...field })).rejects.toThrow(
      /rotated/,
    );
  });
});

describe("signature image", () => {
  it("accepts a PNG and rejects other data, odd sizes and big files", () => {
    expect(validateSignaturePng(pngDataUrl(makePng())).length).toBeGreaterThan(0);
    expect(() =>
      validateSignaturePng(`data:image/png;base64,${Buffer.from("GIF89a....").toString("base64")}`),
    ).toThrow(/PNG/);
    expect(() => validateSignaturePng(pngDataUrl(makePng(5, 5)))).toThrow(/size/);
    const big = Buffer.concat([Buffer.from(makePng()), Buffer.alloc(210 * 1024)]);
    expect(() => validateSignaturePng(pngDataUrl(big))).toThrow(/too large/);
  });

  it("requires consent, a name and a PNG data URL in the signing form", () => {
    const valid = {
      fullName: "Alistair Finch",
      method: "DRAWN",
      image: pngDataUrl(makePng()),
      consent: true,
    };
    expect(signatureInputSchema.safeParse(valid).success).toBe(true);
    expect(signatureInputSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
    expect(signatureInputSchema.safeParse({ ...valid, fullName: " " }).success).toBe(false);
    expect(
      signatureInputSchema.safeParse({ ...valid, image: "data:image/jpeg;base64,AAAA" }).success,
    ).toBe(false);
  });
});

/** Decoded content streams of one page, concatenated. */
function pageContent(document: PDFDocument, index: number): string {
  const contents = document.getPage(index).node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  return refs
    .map((ref) => {
      const stream = (
        ref instanceof PDFRawStream ? ref : document.context.lookup(ref as PDFRef)
      ) as PDFRawStream;
      const filter = stream.dict.get(PDFName.of("Filter"));
      const bytes = Buffer.from(stream.contents);
      return (filter === PDFName.of("FlateDecode") ? inflateSync(bytes) : bytes).toString("latin1");
    })
    .join("\n");
}

describe("stamping", () => {
  it("draws the signature inside its field and appends a certificate page", async () => {
    const source = await makePdf(2);
    const placed = { page: 2, x: 0.55, y: 0.75, width: 0.35, height: 0.12 };
    const signed = await stampSignature(source, placed, makePng(400, 120), {
      documentTitle: "Commercial Lease Agreement",
      fileName: "lease.pdf",
      versionNumber: 3,
      matterReference: "MAT-2026-014",
      signerName: "Ngozi Okoro — Zoë",
      signerRole: "Client",
      signerEmail: "n.okoro@okorodaughters.example",
      method: "DRAWN",
      signedAt: new Date("2026-12-18T10:00:00Z"),
      ip: "203.0.113.7",
      userAgent: "Mozilla/5.0",
      consentText: CONSENT_TEXT,
      sourceSha256: "a".repeat(64),
      signatureImageSha256: "b".repeat(64),
      requestId: "00000000-0000-4000-8000-000000000000",
    });

    const document = await PDFDocument.load(signed);
    expect(document.getPageCount()).toBe(3); // two original pages + certificate
    const { width, height } = document.getPage(1).getSize();
    const rect = fieldToPdfRect({ crop: { x: 0, y: 0, width, height }, rotation: 0 }, placed);

    // pdf-lib draws an image as: translate(x, y) … scale(w, h) … Do
    const match =
      /1 0 0 1 ([\d.]+) ([\d.]+) cm[\s\S]*?([\d.]+) 0 0 ([\d.]+) 0 0 cm[\s\S]*?\/\S+ Do/.exec(
        pageContent(document, 1),
      );
    expect(match, "signature image drawn on page 2").not.toBeNull();
    const [x, y, w, h] = match!.slice(1).map(Number);
    expect(x).toBeGreaterThanOrEqual(rect.x - 0.01);
    expect(y).toBeGreaterThanOrEqual(rect.y - 0.01);
    expect(x + w).toBeLessThanOrEqual(rect.x + rect.width + 0.01);
    expect(y + h).toBeLessThanOrEqual(rect.y + rect.height + 0.01);
    // Page 1 is untouched: no image drawn on it.
    expect(pageContent(document, 0)).not.toMatch(/ Do/);
    // The certificate carries the evidence text.
    // (pdf-lib writes text as hex strings.)
    const hex = (text: string) => Buffer.from(text, "latin1").toString("hex").toUpperCase();
    expect(pageContent(document, 2)).toContain(hex("Signature certificate"));
    expect(pageContent(document, 2)).toContain(hex("MAT-2026-014"));
  });

  it("refuses a field on a page that does not exist", async () => {
    await expect(
      stampSignature(await makePdf(1), { page: 4, ...field }, makePng(), {} as never),
    ).rejects.toThrow(/does not exist/);
  });
});
