import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "@/server/email/crypto";
import { retryDelaySeconds } from "@/server/email/outbox";
import { resolveEmailProvider } from "@/server/email/providers";
import { fillLink, LINK_PLACEHOLDER, renderEmail } from "@/server/email/templates";
import { linkState } from "@/server/services/access-links";

const key = randomBytes(32).toString("base64");
const env = { APP_ENCRYPTION_KEY: key };

describe("token encryption (AES-256-GCM)", () => {
  it("round-trips and uses a fresh IV every time", () => {
    const a = encryptSecret("secret-token", env);
    const b = encryptSecret("secret-token", env);
    expect(Buffer.compare(a, b)).not.toBe(0);
    expect(a.toString("latin1")).not.toContain("secret-token");
    expect(decryptSecret(a, env)).toBe("secret-token");
  });

  it("detects tampering and the wrong key", () => {
    const data = encryptSecret("secret-token", env);
    const tampered = Buffer.from(data);
    tampered[tampered.length - 1] ^= 1;
    expect(() => decryptSecret(tampered, env)).toThrow();
    expect(() =>
      decryptSecret(data, { APP_ENCRYPTION_KEY: randomBytes(32).toString("base64") }),
    ).toThrow();
  });

  it("requires a 32-byte key, and a key in production", () => {
    expect(() => encryptSecret("x", { APP_ENCRYPTION_KEY: "c2hvcnQ=" })).toThrow(/32 bytes/);
    expect(() => encryptSecret("x", { NODE_ENV: "production" })).toThrow(/APP_ENCRYPTION_KEY/);
  });
});

describe("email templates", () => {
  it("render subject, HTML and text with a link placeholder, never a real link", () => {
    const email = renderEmail("DOCUMENT_REQUEST", {
      recipientName: "Alistair Finch",
      title: "Board resolution",
      instructions: "Signed by two directors.",
      dueOn: "20 Dec 2026",
      expiresOn: "1 Jan 2027",
    });
    expect(email.subject).toBe("Document requested: Board resolution");
    expect(email.text).toContain("Dear Alistair Finch,");
    expect(email.text).toContain("Please provide it by 20 Dec 2026.");
    expect(email.html).toContain(LINK_PLACEHOLDER);
    expect(fillLink(email.html, "https://docket.example/upload/abc")).toContain(
      'href="https://docket.example/upload/abc"',
    );
  });

  it("escape user-provided text in HTML", () => {
    const email = renderEmail("CHANGES_REQUESTED", {
      recipientName: "<script>alert(1)</script>",
      title: "Lease",
      note: 'Use "page 2" & sign',
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("&quot;page 2&quot; &amp; sign");
  });

  it("cover every template", () => {
    for (const template of [
      "DOCUMENT_REQUEST",
      "DOCUMENT_REQUEST_REMINDER",
      "CHANGES_REQUESTED",
      "SIGNATURE_INVITATION",
      "SIGNATURE_REMINDER",
      "SIGNED_COPY",
      "ADMIN_UPLOAD_RECEIVED",
      "ADMIN_DOCUMENT_SIGNED",
    ] as const) {
      const email = renderEmail(template, {
        recipientName: "R",
        title: "T",
        appUrl: "https://x.example",
      });
      expect(email.subject.length).toBeGreaterThan(0);
      expect(email.text).toContain("Vale & Hart LLP");
    }
  });
});

describe("outbox retries", () => {
  it("back off exponentially, capped at one hour", () => {
    expect([1, 2, 3, 4, 5].map(retryDelaySeconds)).toEqual([30, 60, 120, 240, 480]);
    expect(retryDelaySeconds(20)).toBe(3600);
  });
});

describe("email provider configuration", () => {
  it("uses the console outside production and requires Resend settings in production", () => {
    expect(resolveEmailProvider({}).name).toBe("console");
    expect(() => resolveEmailProvider({ NODE_ENV: "production" })).toThrow(/RESEND_API_KEY/);
    expect(
      resolveEmailProvider({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.c" })
        .name,
    ).toBe("resend");
    expect(() => resolveEmailProvider({ EMAIL_PROVIDER: "pigeon" })).toThrow(/Unknown/);
  });
});

describe("link state", () => {
  const base = {
    id: "x",
    purpose: "UPLOAD" as const,
    documentRequestId: "r",
    signatureRequestId: null,
    revokedAt: null,
    consumedAt: null,
  };
  it("is revoked, used, expired or live, in that order", () => {
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);
    expect(linkState({ ...base, expiresAt: future })).toBe("live");
    expect(linkState({ ...base, expiresAt: past })).toBe("expired");
    expect(linkState({ ...base, expiresAt: future, consumedAt: past })).toBe("used");
    expect(linkState({ ...base, expiresAt: future, consumedAt: past, revokedAt: past })).toBe(
      "revoked",
    );
  });
});

describe("email log delivery labels", () => {
  it("never presents a console-logged email as delivered", async () => {
    const { deliveryOf } = await import("@/server/email/outbox");
    expect(deliveryOf("SENT", "console-123")).toBe("logged");
    expect(deliveryOf("SENT", "4ef9a417-resend-id")).toBe("provider");
    expect(deliveryOf("QUEUED", null)).toBeNull();
    expect(deliveryOf("FAILED", null)).toBeNull();
  });
});

describe("SMTP provider", () => {
  const env = {
    EMAIL_PROVIDER: "smtp",
    SMTP_USER: "firm@gmail.example",
    SMTP_PASS: "app-password",
    EMAIL_FROM: "Vale & Hart LLP <firm@gmail.example>",
  };

  it("names every missing setting without echoing values, and defaults to Gmail over TLS", async () => {
    const { resolveEmailProvider, smtpSettings } = await import("@/server/email/providers");
    expect(() =>
      resolveEmailProvider({ EMAIL_PROVIDER: "smtp", SMTP_PASS: "secret-value" }),
    ).toThrow(/SMTP_USER, EMAIL_FROM/);
    expect(() =>
      resolveEmailProvider({ EMAIL_PROVIDER: "smtp", SMTP_PASS: "secret-value" }),
    ).not.toThrow(/secret-value/);
    expect(resolveEmailProvider(env).name).toBe("smtp");
    expect(smtpSettings(env)).toMatchObject({ host: "smtp.gmail.com", port: 465 });
    expect(() => smtpSettings({ ...env, SMTP_PORT: "abc" })).toThrow(/SMTP_PORT/);
  });

  it("sends the outbox id as Message-ID, with recipient name, both bodies and the PDF attachment", async () => {
    const nodemailer = (await import("nodemailer")).default;
    const { smtpProvider, smtpSettings } = await import("@/server/email/providers");
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const spy = vi.spyOn(transport, "sendMail");
    const provider = smtpProvider(smtpSettings(env), transport);
    const sent = await provider.send({
      id: "6f1c0d8e-0000-4000-8000-000000000001",
      to: "client@example.com",
      toName: 'Maya "MO" <Okafor>',
      subject: "Please sign: Agreement",
      html: "<p>Hello</p>",
      text: "Hello",
      attachments: [{ filename: "signed.pdf", content: new TextEncoder().encode("%PDF-1.7 test") }],
    });
    expect(sent.messageId).toBe(
      "<docket-outbox-6f1c0d8e-0000-4000-8000-000000000001@smtp.gmail.com>",
    );
    const raw = (await spy.mock.results[0].value).message.toString();
    expect(raw).toMatch(
      /Message-ID:\s+<docket-outbox-6f1c0d8e-0000-4000-8000-000000000001@smtp\.gmail\.com>/,
    );
    expect(raw).toContain("To: Maya MO Okafor <client@example.com>");
    expect(raw).toContain('From: "Vale & Hart LLP" <firm@gmail.example>');
    expect(raw).toContain("Subject: Please sign: Agreement");
    expect(raw).toMatch(/Content-Type: text\/plain/);
    expect(raw).toMatch(/Content-Type: text\/html/);
    expect(raw).toMatch(/Content-Type: application\/pdf; name=signed\.pdf/);
  });
});

describe("email safety guards", () => {
  const smtpEnv = {
    EMAIL_PROVIDER: "smtp",
    SMTP_USER: "firm@gmail.example",
    SMTP_PASS: "app-password",
    EMAIL_FROM: "Vale & Hart LLP <firm@gmail.example>",
  };

  it("recognises reserved test domains (RFC 2606 / 6761) and nothing else", async () => {
    const { isReservedTestAddress } = await import("@/server/email/providers");
    for (const address of [
      "tomas.reyes@harborline-logistics.example",
      "eleanor.vance@valehart.example",
      "a@b.test",
      "a@foo.invalid",
      "a@app.localhost",
      "a@example.com",
      "a@mail.example.org",
      "A@EXAMPLE.NET",
    ]) {
      expect(isReservedTestAddress(address), address).toBe(true);
    }
    for (const address of [
      "someone@gmail.com",
      "student@uni-pr.edu",
      "a@example.co",
      "a@myexample.com",
      "a@test.com",
      "a@examples.org",
    ]) {
      expect(isReservedTestAddress(address), address).toBe(false);
    }
  });

  it("logs reserved addresses instead of handing them to the real provider", async () => {
    const { skippingReservedDomains } = await import("@/server/email/providers");
    const sent: string[] = [];
    const real = {
      name: "smtp" as const,
      send: async (email: { to: string }) => {
        sent.push(email.to);
        return { messageId: "<real@smtp>" };
      },
    };
    const guarded = skippingReservedDomains(real);
    const base = { id: "id-1", subject: "s", html: "h", text: "t" };
    const fictional = await guarded.send({
      ...base,
      to: "tomas.reyes@harborline-logistics.example",
    });
    expect(fictional.messageId).toBe("console-id-1");
    expect(sent).toEqual([]);
    const realOne = await guarded.send({ ...base, to: "client@gmail.com" });
    expect(realOne.messageId).toBe("<real@smtp>");
    expect(sent).toEqual(["client@gmail.com"]);
    expect(guarded.name).toBe("smtp");
  });

  it("never sends real email from a local copy of the app unless explicitly allowed", async () => {
    const { isLocalAppUrl, resolveEmailProvider } = await import("@/server/email/providers");
    for (const url of [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
      "http://docket.localhost",
    ]) {
      expect(isLocalAppUrl(url), url).toBe(true);
      expect(resolveEmailProvider({ ...smtpEnv, APP_URL: url }).name).toBe("console");
    }
    expect(isLocalAppUrl("https://legal-matter-workspace.vercel.app")).toBe(false);
    expect(isLocalAppUrl(undefined)).toBe(false);
    expect(
      resolveEmailProvider({ ...smtpEnv, APP_URL: "https://legal-matter-workspace.vercel.app" })
        .name,
    ).toBe("smtp");
    expect(
      resolveEmailProvider({
        ...smtpEnv,
        APP_URL: "http://localhost:3000",
        EMAIL_ALLOW_LOCAL_DELIVERY: "true",
      }).name,
    ).toBe("smtp");
  });
});
