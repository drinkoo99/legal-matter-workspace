import "server-only";
import nodemailer from "nodemailer";

export type OutgoingEmail = {
  /** The outbox id: also the idempotency key, so a retry never delivers twice. */
  id: string;
  to: string;
  toName?: string | null;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Uint8Array }[];
};

export interface EmailProvider {
  readonly name: "console" | "resend" | "smtp";
  send(email: OutgoingEmail): Promise<{ messageId: string }>;
}

/** Local development and CI: logs that an email was sent, never its body or link. */
export const consoleProvider: EmailProvider = {
  name: "console",
  async send(email) {
    console.info(
      `[email] to=${email.to} subject="${email.subject}" attachments=${email.attachments?.length ?? 0} (console provider; open the Docket email log to view it)`,
    );
    return { messageId: `console-${email.id}` };
  },
};

/** Resend over its HTTP API (no SDK needed). */
export function resendProvider(apiKey: string, from: string): EmailProvider {
  return {
    name: "resend",
    async send(email) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `docket-outbox-${email.id}`,
        },
        body: JSON.stringify({
          from,
          to: [email.toName ? `${email.toName.replace(/[<>"]/g, "")} <${email.to}>` : email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
          attachments: email.attachments?.map((a) => ({
            filename: a.filename,
            content: Buffer.from(a.content).toString("base64"),
          })),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!response.ok || !body.id) {
        throw new Error(`Resend responded ${response.status}: ${body.message ?? "unknown error"}`);
      }
      return { messageId: body.id };
    },
  };
}

export type SmtpSettings = { host: string; port: number; user: string; pass: string; from: string };

/**
 * Any SMTP server (e.g. Gmail with an app password). SMTP has no idempotency key, so the outbox
 * id becomes the Message-ID: a duplicate delivery is recognisable and threads as the same email.
 * The outbox's claim/lock already prevents sending a row twice in normal operation.
 */
export function smtpProvider(
  settings: SmtpSettings,
  transport: nodemailer.Transporter = smtpTransport(settings),
): EmailProvider {
  return {
    name: "smtp",
    async send(email) {
      const info = await transport.sendMail({
        from: settings.from,
        to: email.toName
          ? { name: email.toName.replace(/[<>"]/g, ""), address: email.to }
          : email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        messageId: `<docket-outbox-${email.id}@${settings.host}>`,
        attachments: email.attachments?.map((a) => ({
          filename: a.filename,
          content: Buffer.from(a.content),
          contentType: "application/pdf",
        })),
      });
      if ((info.rejected ?? []).length > 0) {
        throw new Error(`SMTP server rejected the recipient (${info.response})`);
      }
      return { messageId: info.messageId };
    },
  };
}

function smtpTransport(settings: SmtpSettings) {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465, // implicit TLS on 465; STARTTLS is required below otherwise
    requireTLS: settings.port !== 465,
    auth: { user: settings.user, pass: settings.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

/** Reads the SMTP settings; missing values are reported by name, never by value. */
export function smtpSettings(env: Record<string, string | undefined>): SmtpSettings {
  const missing = ["SMTP_USER", "SMTP_PASS", "EMAIL_FROM"].filter((k) => !env[k]);
  if (missing.length > 0) {
    throw new Error(
      `Email is not configured: set ${missing.join(", ")} (or EMAIL_PROVIDER=console)`,
    );
  }
  const port = Number(env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port <= 0) throw new Error("SMTP_PORT must be a port number");
  return {
    host: env.SMTP_HOST || "smtp.gmail.com",
    port,
    user: env.SMTP_USER!,
    pass: env.SMTP_PASS!,
    from: env.EMAIL_FROM!,
  };
}

/**
 * EMAIL_PROVIDER=console (default outside production), resend (needs RESEND_API_KEY and
 * EMAIL_FROM) or smtp (needs SMTP_USER, SMTP_PASS and EMAIL_FROM; SMTP_HOST/SMTP_PORT default to
 * Gmail over TLS). Misconfiguration is reported clearly instead of silently dropping email.
 */
export function resolveEmailProvider(
  env: Record<string, string | undefined> = process.env,
): EmailProvider {
  const name = env.EMAIL_PROVIDER || (env.NODE_ENV === "production" ? "resend" : "console");
  if (name === "console") return consoleProvider;
  if (name === "resend") {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      throw new Error(
        "Email is not configured: set RESEND_API_KEY and EMAIL_FROM (or EMAIL_PROVIDER=console)",
      );
    }
    return resendProvider(env.RESEND_API_KEY, env.EMAIL_FROM);
  }
  if (name === "smtp") return smtpProvider(smtpSettings(env));
  throw new Error(`Unknown EMAIL_PROVIDER "${name}"`);
}
