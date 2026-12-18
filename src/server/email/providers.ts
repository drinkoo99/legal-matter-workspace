import "server-only";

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
  readonly name: "console" | "resend";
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

/**
 * EMAIL_PROVIDER=console (default outside production) or resend (needs RESEND_API_KEY and
 * EMAIL_FROM). Misconfiguration is reported clearly instead of silently dropping email.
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
  throw new Error(`Unknown EMAIL_PROVIDER "${name}"`);
}
