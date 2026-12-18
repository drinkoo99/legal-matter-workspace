import { expect, type Page, test } from "@playwright/test";
import { makePdf } from "../support/pdf";
import { E2E_ADMIN } from "./credentials";

// Document request journey: request → client uploads → changes requested → re-upload → accept.
test.describe.configure({ mode: "serial" });

const TITLE = `Certificate of insurance ${Date.now().toString(36).toUpperCase()}`;
let admin: Page;
let client: Page;
let matterUrl: string;

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  // The client uses a separate browser context: no admin session, like a real client.
  client = await (await browser.newContext()).newPage();
  await admin.goto("/login");
  await admin.getByLabel("Email").fill(E2E_ADMIN.email);
  await admin.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await expect(admin).toHaveURL(/\/dashboard$/);
});
test.afterAll(async () => {
  await admin.close();
  await client.close();
});

const requests = () => admin.getByRole("region", { name: "Document requests" });
const requestRow = () => requests().getByRole("listitem").filter({ hasText: TITLE });

/** The newest client link for an email subject, from the demo email log. */
async function linkFromEmailLog(subject: string): Promise<string> {
  await admin.goto("/emails");
  const open = admin.getByRole("link", { name: `Open client link: ${subject}` }).first();
  await expect(open).toBeVisible();
  const href = await open.getAttribute("href");
  expect(href).toMatch(/\/upload\/[A-Za-z0-9_-]{43}$/);
  return href!;
}

async function clientUploads(link: string, text: string) {
  await client.goto(link);
  const form = client.getByRole("form", { name: "Upload document" });
  await form.getByLabel("Choose a PDF file").setInputFiles({
    name: "certificate.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await makePdf(1, text)),
  });
  await form.getByRole("button", { name: "Upload document" }).click();
  await expect(client.getByRole("heading", { name: "Thank you — document received" })).toBeVisible({
    timeout: 20_000,
  });
}

test("admin requests a document from the client", async () => {
  await admin.goto("/matters?q=MAT-2026-014");
  await admin.getByRole("table", { name: "Matters" }).getByRole("link").first().click();
  await admin.waitForURL(/\/matters\/[0-9a-f-]{36}$/);
  matterUrl = admin.url();
  await requests().getByRole("button", { name: "Request document" }).click();
  const dialog = admin.getByRole("dialog", { name: "Request a document" });
  await dialog.getByLabel("Document").fill(TITLE);
  await dialog.getByLabel("Instructions (optional)").fill("Current policy, all pages.");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(dialog).toBeHidden();
  await expect(requestRow()).toContainText("Requested");
});

test("the client uploads through the emailed link, without an account", async () => {
  const link = await linkFromEmailLog(`Document requested: ${TITLE}`);
  await client.goto(link);
  await expect(client.getByRole("heading", { name: TITLE })).toBeVisible();
  await expect(client.getByText("Current policy, all pages.")).toBeVisible();
  await client.screenshot({ path: "test-results/screens/client-upload.png", fullPage: true });
  await clientUploads(link, "insurance v1");
});

test("admin reviews and requests changes", async () => {
  await admin.goto(matterUrl);
  await expect(requestRow()).toContainText("Needs review");
  await requestRow().getByRole("button", { name: "Review" }).click();
  const dialog = admin.getByRole("dialog", { name: new RegExp(TITLE) });
  await expect(dialog.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("button", { name: "Request changes" }).click();
  await expect(dialog.getByText("Explain what needs to change")).toBeVisible();
  await dialog.getByLabel("Or request changes").fill("The policy schedule page is missing.");
  await admin.screenshot({ path: "test-results/screens/review-submission.png" });
  await dialog.getByRole("button", { name: "Request changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(requestRow()).toContainText("Changes requested");
  await expect(requestRow()).toContainText("The policy schedule page is missing.");
});

test("the client sees the reason and uploads a corrected version", async () => {
  const link = await linkFromEmailLog(`Changes requested: ${TITLE}`);
  await client.goto(link);
  await expect(client.getByRole("note")).toContainText("The policy schedule page is missing.");
  await clientUploads(link, "insurance v2");
});

test("admin accepts the corrected submission", async () => {
  await admin.goto(matterUrl);
  await requestRow().getByRole("button", { name: "Review" }).click();
  const dialog = admin.getByRole("dialog", { name: new RegExp(TITLE) });
  await expect(dialog.getByRole("button", { name: /^v2/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^v1/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Accept submission" }).click();
  await expect(dialog).toBeHidden();
  await expect(requestRow()).toContainText("Accepted");
  // Both submissions are versions of one client document in the library.
  const documents = admin.getByRole("region", { name: "Documents" });
  await expect(documents.getByRole("row").filter({ hasText: TITLE })).toContainText("v2");
});
