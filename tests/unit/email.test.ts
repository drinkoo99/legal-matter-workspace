import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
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
