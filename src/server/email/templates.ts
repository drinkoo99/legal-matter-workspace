/**
 * Email templates. Bodies are rendered when the email is queued, with the literal placeholder
 * {{link}} where the client's secure link goes: the link is inserted only at send time from the
 * encrypted token, so the stored body never contains it.
 */
export const LINK_PLACEHOLDER = "{{link}}";

export type TemplateName =
  | "DOCUMENT_REQUEST"
  | "DOCUMENT_REQUEST_REMINDER"
  | "CHANGES_REQUESTED"
  | "SIGNATURE_INVITATION"
  | "SIGNATURE_REMINDER"
  | "SIGNED_COPY"
  | "ADMIN_UPLOAD_RECEIVED"
  | "ADMIN_DOCUMENT_SIGNED";

export type TemplateData = {
  recipientName: string;
  /** Request or document title. */
  title: string;
  reference?: string;
  instructions?: string | null;
  note?: string | null;
  dueOn?: string | null;
  expiresOn?: string | null;
  signerName?: string;
  /** For admin notifications: where in Docket to look. */
  appUrl?: string;
};

export type RenderedEmail = { subject: string; html: string; text: string };

const FIRM = "Vale & Hart LLP";

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

type Block = { text: string; quote?: boolean };
type Spec = { subject: string; heading: string; blocks: Block[]; button?: string; href?: string };

function layout(spec: Spec): RenderedEmail {
  const paragraphs = spec.blocks
    .map((b) =>
      b.quote
        ? `<p style="margin:0 0 16px;padding:12px 16px;border-left:3px solid #0d5c57;background:#f3f1ec;color:#111c2d">${escapeHtml(b.text)}</p>`
        : `<p style="margin:0 0 16px;color:#4a5565">${escapeHtml(b.text)}</p>`,
    )
    .join("");
  const href = spec.href ?? LINK_PLACEHOLDER;
  const button = spec.button
    ? `<p style="margin:24px 0"><a href="${href}" style="display:inline-block;padding:11px 20px;border-radius:6px;background:#0d5c57;color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(spec.button)}</a></p><p style="margin:0 0 16px;font-size:12px;color:#717985">If the button does not work, copy this link into your browser:<br>${href}</p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f9f8f5;font-family:Inter,Arial,sans-serif;font-size:14px;line-height:22px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e2dc;border-radius:8px">
<tr><td style="padding:24px 32px;border-bottom:1px solid #e5e2dc;font-family:Georgia,serif;font-size:18px;color:#111c2d">${FIRM}</td></tr>
<tr><td style="padding:28px 32px"><h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:22px;font-weight:500;color:#111c2d">${escapeHtml(spec.heading)}</h1>${paragraphs}${button}</td></tr>
<tr><td style="padding:16px 32px;border-top:1px solid #e5e2dc;font-size:12px;color:#717985">Sent by ${FIRM} through Docket. This link is personal; please do not forward it.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    FIRM,
    "",
    spec.heading,
    "",
    ...spec.blocks.map((b) => (b.quote ? `> ${b.text}` : b.text)),
    ...(spec.button ? ["", `${spec.button}: ${href}`] : []),
    "",
    `Sent by ${FIRM} through Docket.`,
  ].join("\n");
  return { subject: spec.subject, html, text };
}

export function renderEmail(template: TemplateName, d: TemplateData): RenderedEmail {
  const due = d.dueOn ? `Please provide it by ${d.dueOn}.` : "";
  const expires = d.expiresOn ? `This secure link expires on ${d.expiresOn}.` : "";
  const greeting = `Dear ${d.recipientName},`;
  switch (template) {
    case "DOCUMENT_REQUEST":
      return layout({
        subject: `Document requested: ${d.title}`,
        heading: "A document has been requested",
        blocks: [
          { text: greeting },
          { text: `${FIRM} asks you to upload the following document: ${d.title}. ${due}`.trim() },
          ...(d.instructions ? [{ text: d.instructions, quote: true }] : []),
          {
            text: `Upload it as a PDF through your secure link. No account is needed. ${expires}`.trim(),
          },
        ],
        button: "Upload document",
      });
    case "DOCUMENT_REQUEST_REMINDER":
      return layout({
        subject: `Reminder: ${d.title}`,
        heading: "Reminder: a document is still needed",
        blocks: [
          { text: greeting },
          { text: `We are still waiting for: ${d.title}. ${due}`.trim() },
          { text: `You can upload it through your secure link. ${expires}`.trim() },
        ],
        button: "Upload document",
      });
    case "CHANGES_REQUESTED":
      return layout({
        subject: `Changes requested: ${d.title}`,
        heading: "Please upload a corrected document",
        blocks: [
          { text: greeting },
          { text: `Thank you for your upload of ${d.title}. We need a corrected version:` },
          ...(d.note ? [{ text: d.note, quote: true }] : []),
          {
            text: `Please upload the corrected PDF through your new secure link. ${expires}`.trim(),
          },
        ],
        button: "Upload corrected document",
      });
    case "SIGNATURE_INVITATION":
      return layout({
        subject: `Please sign: ${d.title}`,
        heading: "A document is ready for your signature",
        blocks: [
          { text: greeting },
          { text: `${FIRM} has asked you to review and sign ${d.title}.` },
          ...(d.instructions ? [{ text: d.instructions, quote: true }] : []),
          {
            text: `Open your secure link to read the document and sign it electronically. ${expires}`.trim(),
          },
        ],
        button: "Review and sign",
      });
    case "SIGNATURE_REMINDER":
      return layout({
        subject: `Reminder: please sign ${d.title}`,
        heading: "Reminder: your signature is needed",
        blocks: [
          { text: greeting },
          { text: `${d.title} is still waiting for your signature.` },
          { text: `Open your secure link to review and sign it. ${expires}`.trim() },
        ],
        button: "Review and sign",
      });
    case "SIGNED_COPY":
      return layout({
        subject: `Signed: ${d.title}`,
        heading: "Your signed document",
        blocks: [
          { text: greeting },
          {
            text: `Thank you for signing ${d.title}. A copy of the signed PDF is attached for your records.`,
          },
        ],
      });
    case "ADMIN_UPLOAD_RECEIVED":
      return layout({
        subject: `Upload received: ${d.title}${d.reference ? ` (${d.reference})` : ""}`,
        heading: "A client uploaded a document",
        blocks: [
          { text: `${d.signerName ?? "The client"} uploaded ${d.title}. It is ready for review.` },
        ],
        button: "Open in Docket",
        href: d.appUrl,
      });
    case "ADMIN_DOCUMENT_SIGNED":
      return layout({
        subject: `Signed: ${d.title}${d.reference ? ` (${d.reference})` : ""}`,
        heading: "A document was signed",
        blocks: [{ text: `${d.signerName ?? "The signer"} signed ${d.title}.` }],
        button: "Open in Docket",
        href: d.appUrl,
      });
  }
}

/** Inserts the link into a stored body (at send time only). */
export function fillLink(body: string, link: string): string {
  return body.replaceAll(LINK_PLACEHOLDER, link);
}
