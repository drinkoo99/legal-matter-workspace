import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { makePdf } from "../support/pdf";
import { E2E_ADMIN } from "./credentials";

// Signing journeys: client signature through a secure link, and the administrator signing.
test.describe.configure({ mode: "serial" });

const stamp = Date.now().toString(36).toUpperCase();
const CLIENT_DOC = `Lease Schedule ${stamp}`;
const ADMIN_DOC = `Engagement Letter ${stamp}`;
let admin: Page;
let client: Page;
let matterUrl: string;

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  client = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await admin.goto("/login");
  await admin.getByLabel("Email").fill(E2E_ADMIN.email);
  await admin.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await expect(admin).toHaveURL(/\/dashboard$/);
  await admin.goto("/matters?q=MAT-2026-013");
  await admin.getByRole("table", { name: "Matters" }).getByRole("link").first().click();
  await admin.waitForURL(/\/matters\/[0-9a-f-]{36}$/);
  matterUrl = admin.url();
});
test.afterAll(async () => {
  await admin.close();
  await client.close();
});

const documentsRegion = () => admin.getByRole("region", { name: "Documents" });
const signaturesRegion = () => admin.getByRole("region", { name: "Signatures" });

async function uploadDocument(title: string) {
  await documentsRegion().getByRole("button", { name: "Upload document" }).first().click();
  const dialog = admin.getByRole("dialog", { name: "Upload document" });
  await dialog.getByLabel("Choose a PDF file").setInputFiles({
    name: `${title}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from(await makePdf(2, title)),
  });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await admin.getByRole("option", { name: "Engagement" }).click();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

async function openMenu(title: string, item: string) {
  const row = documentsRegion().getByRole("row").filter({ hasText: title });
  await row.getByRole("button", { name: `More actions for ${title}` }).click();
  await admin.getByRole("menuitem", { name: item }).click();
}

/** Clicks a point on a rendered page of the workbench, given as fractions of the page. */
async function placeField(page: number, x: number, y: number) {
  const box = admin.locator(`[data-page="${page}"]`);
  await expect(box.locator("canvas")).toBeVisible({ timeout: 20_000 });
  await box.scrollIntoViewIfNeeded();
  const rect = (await box.boundingBox())!;
  await box.click({ position: { x: rect.width * x, y: rect.height * y } });
  await expect(
    admin.getByRole("group", {
      name: `Signature field on page ${page}. Arrow keys move it; plus and minus resize it.`,
    }),
  ).toBeVisible();
}

test("admin places a field and sends a document for signature", async () => {
  await uploadDocument(CLIENT_DOC);
  await openMenu(CLIENT_DOC, "Request signature");
  await expect(admin.getByRole("heading", { level: 1, name: "Request signature" })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Send for signature" })).toBeDisabled();
  await placeField(2, 0.65, 0.85);
  // Keyboard users can resize the field as well as move it.
  const field = admin.getByRole("group", { name: /^Signature field on page 2/ });
  const widthBefore = (await field.boundingBox())!.width;
  await field.focus();
  await field.press("+");
  await expect.poll(async () => (await field.boundingBox())!.width).toBeGreaterThan(widthBefore);
  await field.press("-");
  await expect.poll(async () => (await field.boundingBox())!.width).toBeCloseTo(widthBefore, 0);
  await admin.getByLabel("Message (optional)").fill("Please sign the schedule.");
  await admin.screenshot({ path: "test-results/screens/sign-workbench.png" });
  await admin.getByRole("button", { name: "Send for signature" }).click();
  await admin.waitForURL(matterUrl);
  const card = signaturesRegion().getByRole("listitem").filter({ hasText: CLIENT_DOC });
  await expect(card).toContainText("Sent");
});

test("the client reviews, draws a signature, consents and signs", async () => {
  await admin.goto("/emails");
  const open = admin
    .getByRole("link", { name: new RegExp(`Open client link: Please sign: ${CLIENT_DOC}`) })
    .first();
  const link = (await open.getAttribute("href"))!;
  expect(link).toMatch(/\/sign\/[A-Za-z0-9_-]{43}$/);

  await client.goto(link);
  await expect(client.getByRole("heading", { name: CLIENT_DOC })).toBeVisible();
  await expect(client.getByText("Sign here")).toBeVisible({ timeout: 20_000 });
  await expect(client.getByText("“Please sign the schedule.”")).toBeVisible();
  await client.getByRole("button", { name: "Continue to sign" }).click();

  const form = client.getByRole("form", { name: "Sign the document" });
  await form.getByRole("tab", { name: "Draw" }).click();
  const pad = form.getByRole("img", { name: /Signature drawing area/ });
  const box = (await pad.boundingBox())!;
  await client.mouse.move(box.x + 30, box.y + box.height * 0.7);
  await client.mouse.down();
  for (let i = 1; i <= 12; i += 1) {
    await client.mouse.move(box.x + 30 + i * 25, box.y + box.height * (0.7 - (i % 3) * 0.15));
  }
  await client.mouse.up();
  await expect(form.getByText("Signature captured")).toBeVisible();
  await expect(form.getByRole("button", { name: "Sign document" })).toBeDisabled();
  await form.getByRole("checkbox").click();
  await client.screenshot({ path: "test-results/screens/client-sign.png", fullPage: true });
  await form.getByRole("button", { name: "Sign document" }).click();
  await expect(client.getByRole("heading", { name: "Document signed" })).toBeVisible({
    timeout: 30_000,
  });

  const [download] = await Promise.all([
    client.waitForEvent("download"),
    client.getByRole("button", { name: "Download signed copy" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\(signed\)\.pdf$/);
});

test("admin sees Signed and downloads the signed PDF with its certificate", async () => {
  await admin.goto(matterUrl);
  const card = signaturesRegion().getByRole("listitem").filter({ hasText: CLIENT_DOC });
  await expect(card).toContainText("Signed");
  await expect(card.getByRole("list", { name: "Signing progress" })).not.toContainText("Pending");

  const [download] = await Promise.all([
    admin.waitForEvent("download"),
    card.getByRole("button", { name: `Download signed ${CLIENT_DOC}` }).click(),
  ]);
  const bytes = await readFile((await download.path())!);
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(3); // two pages + signature certificate

  await card.getByRole("button", { name: "Evidence" }).click();
  const evidence = admin.getByRole("dialog", { name: "Signature evidence" });
  await expect(evidence).toContainText("Drawn signature");
  await expect(evidence).toContainText("Signed file SHA-256");
  await admin.keyboard.press("Escape");
  // The library shows the signed copy as the current version.
  await expect(documentsRegion().getByRole("row").filter({ hasText: CLIENT_DOC })).toContainText(
    "v2",
  );
});

test("the administrator signs a document with a typed signature", async () => {
  await uploadDocument(ADMIN_DOC);
  await openMenu(ADMIN_DOC, `Sign as Eleanor Vance`);
  await expect(admin.getByRole("heading", { level: 1, name: "Sign document" })).toBeVisible();
  await placeField(1, 0.3, 0.8);
  await expect(admin.getByLabel("Full name")).toHaveValue("Eleanor Vance");
  await expect(admin.getByLabel("Signature preview")).toContainText("Eleanor Vance");
  await admin.getByRole("checkbox").click();
  await admin.getByRole("button", { name: "Sign document" }).click();
  await admin.waitForURL(matterUrl, { timeout: 30_000 });
  const card = signaturesRegion().getByRole("listitem").filter({ hasText: ADMIN_DOC });
  await expect(card).toContainText("Signed by Eleanor Vance");
  await expect(documentsRegion().getByRole("row").filter({ hasText: ADMIN_DOC })).toContainText(
    "Signed",
  );
});

test("admin sees the client's signature in notifications and the email log", async () => {
  await admin.goto("/dashboard");
  const bell = admin.getByRole("button", { name: /^Notifications, \d+ unread$/ });
  await expect(bell).toBeVisible();
  await bell.click();
  const item = admin.getByRole("menuitem", { name: new RegExp(`signed “${CLIENT_DOC}”`) });
  await expect(item).toBeVisible();
  await item.click();
  await admin.waitForURL(matterUrl);

  await admin
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: /Notifications/ })
    .click();
  await expect(admin.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  await expect(admin.getByRole("region", { name: "Pending actions" })).toContainText(
    "awaiting signature",
  );
  await expect(
    admin
      .getByRole("list", { name: "Notifications" })
      .getByText(/opened “.+” for signature/)
      .first(),
  ).toBeVisible();
  await admin.getByRole("button", { name: "Mark all as read" }).click();
  await expect(admin.getByText("0 unread")).toBeVisible();

  await admin
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Email log" })
    .click();
  const emails = admin.getByRole("list", { name: "Emails" });
  await expect(emails.getByText(`Please sign: ${CLIENT_DOC} (version 1)`).first()).toBeVisible();
  await expect(emails.getByText(`Signed: ${CLIENT_DOC}`).first()).toBeVisible();
  await admin.getByRole("button", { name: "Send pending emails" }).click();
  await expect(emails.getByText("queued")).toHaveCount(0);
  // The console provider only logs: the log must say so instead of claiming delivery.
  await expect(admin.getByTestId("email-delivery-mode")).toContainText("Delivery: log only");
  await expect(emails.getByText("logged only").first()).toBeVisible();
  await expect(emails.getByText(/^sent$/)).toHaveCount(0);
  await admin.screenshot({ path: "test-results/screens/email-log.png", fullPage: true });
});
