/**
 * Demo workflows for the fictional seed (run after `prisma/seed.ts`): PDFs with version history,
 * client document requests in every review state, a signature in progress, a document signed by
 * the client and one signed by the firm.
 *
 * Everything goes through the application's own services, exactly as the API does, so every
 * database rule (state machines, immutable versions, append-only activity, signing evidence)
 * applies. Client steps use the same token-based functions as the public pages.
 *
 * Additive and re-runnable: a matter is only filled while it has no documents, tasks or notes of
 * its own; nothing existing is changed or removed. Emails go to the seeded `.example` contacts
 * and are recorded in the Email Log (console provider), never delivered.
 *
 * Run with the `react-server` condition (services import `server-only`):
 *   npm run db:seed:workflows
 */
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { deflateSync, crc32 } from "node:zlib";
import type { DocumentCategory } from "@/lib/domain";
import type { SignatureField } from "@/lib/signing";
import { createSession, revokeSession, type AuthContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { decryptSecret } from "@/server/email/crypto";
import { processOutbox } from "@/server/email/outbox";
import { consoleProvider } from "@/server/email/providers";
import { getStorage } from "@/server/storage";
import { sha256Hex } from "@/server/pdf/inspect";
import {
  acceptRequest,
  createClientUpload,
  createRequest,
  finalizeClientUpload,
  requestChanges,
} from "@/server/services/document-requests";
import { createUpload, finalizeUpload, type DocumentDetail } from "@/server/services/documents";
import { createNote } from "@/server/services/notes";
import {
  adminSign,
  createSignatureRequest,
  signAsClient,
  startSigning,
  viewSigning,
} from "@/server/services/signatures";
import { createTask } from "@/server/services/tasks";

// Links are delivered by this script itself (console provider), not after a response.
process.env.EMAIL_DELIVERY = "manual";

const ADMIN_EMAIL = (
  process.env.SEED_ADMIN_EMAIL ?? "eleanor.vance@valehart.example"
).toLowerCase();
const META = { ip: null, userAgent: "Docket demo seed" };
const FIELD: SignatureField = { page: 2, x: 0.12, y: 0.72, width: 0.34, height: 0.08 };

// ───────── Fictional PDFs ─────────

/** A two-page fictional legal document with a firm header, clauses and a signature block. */
async function legalPdf(title: string, reference: string, clauses: string[], revision?: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setAuthor("Vale & Hart LLP (fictional demo)");
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0.11, 0.15, 0.2);
  const muted = rgb(0.35, 0.38, 0.42);

  const header = (page: ReturnType<typeof pdf.addPage>, n: number) => {
    page.drawText("VALE & HART LLP", { x: 72, y: 790, size: 10, font: bold, color: ink });
    page.drawText(`${reference}  ·  Fictional demonstration document`, {
      x: 72,
      y: 776,
      size: 8,
      font: serif,
      color: muted,
    });
    page.drawLine({
      start: { x: 72, y: 768 },
      end: { x: 523, y: 768 },
      thickness: 0.5,
      color: muted,
    });
    page.drawText(`Page ${n} of 2`, { x: 480, y: 40, size: 8, font: serif, color: muted });
  };
  const wrap = (text: string, width = 88) => {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      if ((line + " " + word).trim().length > width) {
        lines.push(line);
        line = word;
      } else line = (line + " " + word).trim();
    }
    if (line) lines.push(line);
    return lines;
  };

  const first = pdf.addPage([595, 842]);
  header(first, 1);
  first.drawText(title, { x: 72, y: 720, size: 18, font: bold, color: ink });
  if (revision) first.drawText(revision, { x: 72, y: 700, size: 10, font: serif, color: muted });
  let y = 670;
  clauses.forEach((clause, i) => {
    for (const [j, line] of wrap(`${i + 1}.  ${clause}`).entries()) {
      first.drawText(j === 0 ? line : `     ${line}`, {
        x: 72,
        y,
        size: 11,
        font: serif,
        color: ink,
      });
      y -= 16;
    }
    y -= 8;
  });

  const second = pdf.addPage([595, 842]);
  header(second, 2);
  second.drawText("Execution", { x: 72, y: 720, size: 14, font: bold, color: ink });
  for (const [i, line] of wrap(
    "Signed electronically by the party named below. The signature, the signer's name and the time of signing are recorded on the evidence page that Docket appends to the signed copy.",
  ).entries()) {
    second.drawText(line, { x: 72, y: 696 - i * 16, size: 11, font: serif, color: ink });
  }
  second.drawText("Signature", {
    x: 72,
    y: 842 * (1 - FIELD.y) - 64,
    size: 9,
    font: serif,
    color: muted,
  });
  return pdf.save();
}

/** A drawn-looking signature: a transparent PNG with a smooth dark stroke. */
function signaturePng(width = 360, height = 110): string {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  const plot = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const px = Math.round(x + dx);
        const py = Math.round(y + dy);
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const o = py * (width * 4 + 1) + 1 + px * 4;
        raw[o] = 17;
        raw[o + 1] = 28;
        raw[o + 2] = 45;
        raw[o + 3] = 255;
      }
    }
  };
  for (let t = 0; t < 1; t += 0.0008) {
    const x = 20 + t * (width - 40);
    const y = height / 2 + Math.sin(t * 19) * 22 * (1 - t * 0.6) + Math.cos(t * 7) * 8;
    plot(x, y);
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

// ───────── Steps through the services ─────────

async function upload(
  auth: AuthContext,
  matterId: string,
  bytes: Uint8Array,
  file: { title: string; fileName: string; category: DocumentCategory; documentId?: string },
): Promise<DocumentDetail> {
  const ticket = await createUpload(
    matterId,
    {
      fileName: file.fileName,
      sizeBytes: bytes.length,
      contentType: "application/pdf",
      documentId: file.documentId,
    },
    auth.admin,
  );
  const session = await db.uploadSession.findUniqueOrThrow({
    where: { id: ticket.uploadId },
    select: { stagingKey: true },
  });
  await getStorage().write(session.stagingKey, bytes);
  return finalizeUpload(
    matterId,
    ticket.uploadId,
    { title: file.title, category: file.category },
    auth.admin,
  );
}

/** Records queued emails in the Email Log (console provider), as delivery after a response would. */
async function deliver(): Promise<number> {
  let processed = 0;
  for (;;) {
    const r = await processOutbox({ provider: consoleProvider, limit: 50 });
    const n = r.sent + r.failed + r.retried + r.cancelled;
    processed += n;
    if (n === 0) return processed;
  }
}

/** The raw client token of the newest link email for a request (the seed is its own inbox). */
async function latestToken(target: { documentRequestId?: string; signatureRequestId?: string }) {
  const email = await db.emailOutbox.findFirst({
    where: {
      accessToken: {
        documentRequestId: target.documentRequestId,
        signatureRequestId: target.signatureRequestId,
      },
      tokenCiphertext: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: { tokenCiphertext: true },
  });
  if (!email?.tokenCiphertext) throw new Error("No link email was queued");
  await deliver();
  return decryptSecret(email.tokenCiphertext);
}

async function clientUploads(requestId: string, bytes: Uint8Array, fileName: string) {
  const token = await latestToken({ documentRequestId: requestId });
  const ticket = await createClientUpload(token, { fileName, sizeBytes: bytes.length });
  const session = await db.uploadSession.findUniqueOrThrow({
    where: { id: ticket.uploadId },
    select: { stagingKey: true },
  });
  await getStorage().write(session.stagingKey, bytes);
  await finalizeClientUpload(token, ticket.uploadId);
}

const signerName = async (matterId: string) =>
  (
    await db.matter.findUniqueOrThrow({
      where: { id: matterId },
      select: { client: { select: { contactName: true } } },
    })
  ).client.contactName;

// ───────── Scenarios ─────────

type Matter = { id: string; reference: string; title: string };

const scenarios: Record<string, (auth: AuthContext, m: Matter) => Promise<void>> = {
  // Lease with two versions out for the client's signature (viewed, not yet signed), and a
  // client upload waiting for review.
  "MAT-2026-014": async (auth, m) => {
    const lease = await upload(
      auth,
      m.id,
      await legalPdf(
        "Commercial Lease — Unit 4",
        m.reference,
        [
          "The Landlord lets the Premises at 42 Bishopsgate to the Tenant for a term of ten years.",
          "The initial annual rent is payable quarterly in advance on the usual quarter days.",
          "The Tenant may break the lease on the fifth anniversary on six months' written notice.",
          "Repair, insurance and service charge obligations are set out in the Schedules.",
        ],
        "Draft 1",
      ),
      { title: "Commercial Lease — Unit 4", fileName: "Lease-Unit4-draft1.pdf", category: "LEASE" },
    );
    const v2 = await upload(
      auth,
      m.id,
      await legalPdf(
        "Commercial Lease — Unit 4",
        m.reference,
        [
          "The Landlord lets the Premises at 42 Bishopsgate to the Tenant for a term of ten years.",
          "The initial annual rent is payable quarterly in advance on the usual quarter days.",
          "The Tenant may break the lease on the fifth anniversary on three months' written notice.",
          "Rent review on the fifth anniversary is upwards only, by reference to open market rent.",
          "Repair, insurance and service charge obligations are set out in the Schedules.",
        ],
        "Engrossment — agreed with Landlord Counsel",
      ),
      {
        title: "Commercial Lease — Unit 4",
        fileName: "Lease-Unit4-engrossment.pdf",
        category: "LEASE",
        documentId: lease.id,
      },
    );
    const sent = await createSignatureRequest(
      m.id,
      {
        documentId: v2.id,
        versionId: v2.current.id,
        field: FIELD,
        message: "Please review and sign the engrossed lease before completion.",
      },
      auth,
    );
    await viewSigning(await latestToken({ signatureRequestId: sent.id }));

    const request = await createRequest(
      m.id,
      {
        title: "Certificate of incorporation",
        instructions:
          "A certified copy of Northstar Properties Ltd.'s certificate of incorporation.",
        dueOn: "",
        category: "CORPORATE",
      },
      auth.admin,
    );
    await clientUploads(
      request.id,
      await legalPdf("Certificate of Incorporation", m.reference, [
        "Northstar Properties Ltd. (a fictional company) is incorporated under the Companies Act.",
        "Certified as a true copy of the original by the company secretary.",
      ]),
      "Northstar-certificate-of-incorporation.pdf",
    );
  },

  // Fully signed by the client (signed copy with evidence) and an accepted client document.
  "MAT-2026-012": async (auth, m) => {
    const agreement = await upload(
      auth,
      m.id,
      await legalPdf("Supplier Framework Agreement", m.reference, [
        "This framework governs every call-off order placed by Halcyon Foods Ltd. with its suppliers.",
        "Each supplier warrants compliance with the Halcyon Supplier Code of Conduct.",
        "Liability of either party is capped at the total charges paid in the preceding 12 months.",
        "The agreement runs for three years and may be extended by written agreement.",
      ]),
      {
        title: "Supplier Framework Agreement",
        fileName: "Supplier-Framework-Agreement.pdf",
        category: "CORPORATE",
      },
    );
    const sent = await createSignatureRequest(
      m.id,
      {
        documentId: agreement.id,
        versionId: agreement.current.id,
        field: FIELD,
        message: "Final form agreed — please sign.",
      },
      auth,
    );
    const token = await latestToken({ signatureRequestId: sent.id });
    await viewSigning(token);
    await startSigning(token);
    await signAsClient(
      token,
      {
        fullName: await signerName(m.id),
        method: "DRAWN",
        image: signaturePng(),
        consent: true,
      },
      META,
    );

    const request = await createRequest(
      m.id,
      {
        title: "Signed board resolution",
        instructions: "The board resolution approving the framework, signed by two directors.",
        dueOn: "",
        category: "CORPORATE",
      },
      auth.admin,
    );
    await clientUploads(
      request.id,
      await legalPdf("Board Resolution", m.reference, [
        "RESOLVED that the Supplier Framework Agreement be approved in the agreed form.",
        "RESOLVED that any director be authorised to sign it on behalf of the company.",
      ]),
      "Halcyon-board-resolution.pdf",
    );
    await acceptRequest(m.id, request.id, auth.admin);
  },

  // A client upload sent back for correction, and a firm document signed by the firm.
  "MAT-2026-011": async (auth, m) => {
    const request = await createRequest(
      m.id,
      {
        title: "Audited accounts FY2025",
        instructions: "The full audited accounts, including the auditor's signed report.",
        dueOn: "",
        category: "DUE_DILIGENCE",
      },
      auth.admin,
    );
    await clientUploads(
      request.id,
      await legalPdf("Accounts FY2025 (extract)", m.reference, [
        "Balance sheet and profit and loss account for the year ended 31 March 2025.",
        "Notes 1 to 14 to the accounts.",
      ]),
      "Accounts-FY2025-extract.pdf",
    );
    await requestChanges(
      m.id,
      request.id,
      "This is an extract only. Please upload the full accounts including the auditor's signed report.",
      auth.admin,
    );

    const disclosure = await upload(
      auth,
      m.id,
      await legalPdf("Disclosure Letter", m.reference, [
        "This letter sets out the Sellers' disclosures against the Warranties in the Share Purchase Agreement.",
        "General disclosures: the contents of the data room as at the date of this letter.",
        "Specific disclosures are made against each numbered Warranty in the Schedule.",
      ]),
      { title: "Disclosure Letter", fileName: "Disclosure-Letter.pdf", category: "CORPORATE" },
    );
    await adminSign(
      m.id,
      {
        documentId: disclosure.id,
        versionId: disclosure.current.id,
        field: FIELD,
        signature: {
          fullName: auth.admin.name,
          method: "DRAWN",
          image: signaturePng(),
          consent: true,
        },
      },
      auth,
      META,
    );
  },

  // A client request still waiting for the client, and the working draft.
  "MAT-2026-013": async (auth, m) => {
    await upload(
      auth,
      m.id,
      await legalPdf(
        "Licence to Assign — Unit 3",
        m.reference,
        [
          "The Landlord consents to the assignment of the lease of Unit 3 to the Assignee.",
          "The Assignee covenants to observe the tenant covenants in the lease from completion.",
          "The Assignor enters into an authorised guarantee agreement in the agreed form.",
        ],
        "Draft for client comment",
      ),
      {
        title: "Licence to Assign — draft",
        fileName: "Licence-to-Assign-draft.pdf",
        category: "LEASE",
      },
    );
    const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await createRequest(
      m.id,
      {
        title: "Assignee's last two years of accounts",
        instructions: "The Landlord needs these to approve the Assignee's covenant strength.",
        dueOn: due,
        category: "DUE_DILIGENCE",
      },
      auth.admin,
    );
  },
};

const extras: Record<string, { tasks: { title: string; dueInDays?: number }[]; note: string }> = {
  "MAT-2026-012": {
    tasks: [{ title: "Circulate signed framework to Halcyon procurement", dueInDays: 3 }],
    note: "Client signed electronically; signed copy and evidence page are in the document library.",
  },
  "MAT-2026-011": {
    tasks: [
      { title: "Chase full audited accounts from the Sellers", dueInDays: 2 },
      { title: "Update disclosure bundle index", dueInDays: 6 },
    ],
    note: "Accounts extract was not sufficient; correction requested through the client link.",
  },
  "MAT-2026-013": {
    tasks: [{ title: "Review Assignee covenant strength once accounts arrive", dueInDays: 7 }],
    note: "Landlord's solicitors want the Assignee's accounts before giving consent.",
  },
  "MAT-2026-001": {
    tasks: [
      { title: "Prepare group structure chart (pre and post)", dueInDays: 4 },
      { title: "Draft board minutes for the hive-down", dueInDays: 9 },
    ],
    note: "Tax counsel to confirm the stamp duty relief position before the hive-down.",
  },
  "MAT-2026-005": {
    tasks: [{ title: "Mark up privacy notice for the new newsletter sign-up", dueInDays: 5 }],
    note: "Client wants the cookie banner wording reviewed at the same time.",
  },
};

async function isEmpty(matterId: string) {
  const [documents, tasks, notes, requests] = await Promise.all([
    db.document.count({ where: { matterId } }),
    db.task.count({ where: { matterId } }),
    db.note.count({ where: { matterId } }),
    db.documentRequest.count({ where: { matterId } }),
  ]);
  return documents + tasks + notes + requests === 0;
}

async function main() {
  const admin = await db.adminUser.findUnique({
    where: { email: ADMIN_EMAIL },
    select: { id: true, name: true, email: true },
  });
  if (!admin) throw new Error("Run the base seed first (no demo administrator found)");
  const session = await createSession(admin.id, META);
  const auth: AuthContext = { admin, sessionId: session.sessionId };
  const filled: string[] = [];
  const started = new Date();
  try {
    for (const reference of new Set([...Object.keys(scenarios), ...Object.keys(extras)])) {
      const matter = await db.matter.findUnique({
        where: { reference },
        select: { id: true, reference: true, title: true, archivedAt: true },
      });
      // Only the seed's own untouched matters are filled; the 014 lease matter already has seeded
      // tasks and notes, so it is checked for documents and requests only.
      if (!matter || matter.archivedAt) continue;
      const untouched =
        reference === "MAT-2026-014"
          ? (await db.document.count({ where: { matterId: matter.id } })) +
              (await db.documentRequest.count({ where: { matterId: matter.id } })) ===
            0
          : await isEmpty(matter.id);
      if (!untouched) continue;
      await scenarios[reference]?.(auth, matter);
      const extra = extras[reference];
      for (const task of extra?.tasks ?? []) {
        const dueOn = task.dueInDays
          ? new Date(Date.now() + task.dueInDays * 86_400_000).toISOString().slice(0, 10)
          : "";
        await createTask(matter.id, { title: task.title, dueOn }, admin);
      }
      if (extra) await createNote(matter.id, { body: extra.note }, admin);
      filled.push(reference);
    }
    // Record the remaining queued emails in the Email Log without delivering them.
    await deliver();
    const processed = await db.emailOutbox.count({ where: { createdAt: { gte: started } } });
    console.log(
      filled.length
        ? `Demo workflows added to ${filled.join(", ")} (${processed} emails recorded in the Email Log).`
        : "Demo workflows already present; nothing to do.",
    );
  } finally {
    await revokeSession(session.sessionId);
  }
}

// Integrity check of what was stored: every version's bytes match its recorded hash.
async function verify() {
  const versions = await db.documentVersion.findMany({
    select: { storageKey: true, sha256: true },
  });
  for (const v of versions) {
    const bytes = await getStorage().read(v.storageKey);
    if (!bytes || sha256Hex(bytes) !== v.sha256)
      throw new Error(`Stored file mismatch: ${v.storageKey}`);
  }
}

main()
  .then(() => (process.env.SEED_VERIFY === "1" ? verify() : undefined))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
