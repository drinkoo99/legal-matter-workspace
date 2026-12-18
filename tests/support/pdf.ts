import { PDFDocument, StandardFonts } from "pdf-lib";

/** A small, valid PDF with the given number of pages and a line of text on each. */
export async function makePdf(pages = 1, text = "Docket test document"): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    const page = document.addPage([595, 842]);
    page.drawText(`${text} — page ${i + 1}`, { x: 72, y: 760, size: 14, font });
  }
  return document.save();
}

/** A PDF whose trailer declares encryption (as password-protected files do). */
export async function makeEncryptedPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage();
  const plain = Buffer.from(await document.save({ useObjectStreams: false })).toString("latin1");
  const encrypted = plain.replace(
    /trailer\s*<</,
    "trailer\n<<\n/Encrypt << /Filter /Standard /V 1 /R 2 /O <00> /U <00> /P -4 >>",
  );
  return new Uint8Array(Buffer.from(encrypted, "latin1"));
}
