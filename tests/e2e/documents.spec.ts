import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { makePdf } from "../support/pdf";
import { E2E_ADMIN } from "./credentials";

// The document journey on a seeded matter: upload, preview, download, new version, history.
test.describe.configure({ mode: "serial" });

const TITLE = `Heads of Terms ${Date.now().toString(36).toUpperCase()}`;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
test.afterAll(async () => {
  await page.close();
});

const documents = () => page.getByRole("region", { name: "Documents" });
const row = () => documents().getByRole("row").filter({ hasText: TITLE });

async function expectRenderedPdf() {
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible();
  // react-pdf draws each page onto a canvas once the signed URL has been fetched.
  await expect(dialog.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
  return dialog;
}

test("opens a matter and uploads a PDF", async () => {
  await page.goto("/matters?q=MAT-2026-014");
  await page.getByRole("table", { name: "Matters" }).getByRole("link").first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Commercial Lease Agreement" }),
  ).toBeVisible();

  await documents().getByRole("button", { name: "Upload document" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload document" });
  // A non-PDF is refused in the browser before anything is sent.
  await dialog.getByLabel("Choose a PDF file").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a pdf"),
  });
  await expect(dialog.getByRole("alert")).toHaveText("Only PDF files can be uploaded.");

  await dialog.getByLabel("Choose a PDF file").setInputFiles({
    name: "heads-of-terms.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await makePdf(2, "Heads of terms v1")),
  });
  await dialog.getByLabel("Title").fill(TITLE);
  await dialog.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Lease" }).click();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();

  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(row()).toBeVisible();
  await expect(row()).toContainText("v1");
  await documents().screenshot({ path: "test-results/screens/documents-panel.png" });
  await expect(
    page
      .getByRole("region", { name: "Activity timeline" })
      .getByText(`Eleanor Vance uploaded “${TITLE}”`),
  ).toBeVisible();
});

test("previews and downloads the document", async () => {
  await row()
    .getByRole("button", { name: `Preview ${TITLE}` })
    .click();
  const dialog = await expectRenderedPdf();
  await expect(dialog.locator("canvas")).toHaveCount(2);
  await page.screenshot({ path: "test-results/screens/document-preview.png" });
  await page.keyboard.press("Escape");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row()
      .getByRole("button", { name: `Download ${TITLE}` })
      .click(),
  ]);
  expect(download.suggestedFilename()).toBe("heads-of-terms.pdf");
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
});

test("uploads a second version and shows the history", async () => {
  await row()
    .getByRole("button", { name: `More actions for ${TITLE}` })
    .click();
  await page.getByRole("menuitem", { name: "Upload new version" }).click();
  const dialog = page.getByRole("dialog", { name: "Upload new version" });
  await expect(dialog).toContainText("will become version 2");
  await dialog.getByLabel("Choose a PDF file").setInputFiles({
    name: "heads-of-terms-v2.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await makePdf(3, "Heads of terms v2")),
  });
  await dialog.getByRole("button", { name: "Upload version" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(row()).toContainText("v2");
  await expect(row()).toContainText("+1 earlier");

  await row()
    .getByRole("button", { name: `More actions for ${TITLE}` })
    .click();
  await page.getByRole("menuitem", { name: "Version history" }).click();
  const history = page.getByRole("dialog", { name: "Version history" });
  const versions = history.getByRole("list", { name: "Versions" }).getByRole("listitem");
  await expect(versions).toHaveCount(2);
  await expect(versions.nth(0)).toContainText("heads-of-terms-v2.pdf");
  await expect(versions.nth(0)).toContainText("Current");
  await expect(versions.nth(1)).toContainText("heads-of-terms.pdf");
  await page.screenshot({ path: "test-results/screens/version-history.png" });
});

test("opens and downloads the previous version", async () => {
  const history = page.getByRole("dialog", { name: "Version history" });
  await history.getByRole("button", { name: "Preview version 1" }).click();
  const preview = await expectRenderedPdf();
  await expect(preview).toContainText("v1 · 2 pages");
  await expect(preview.locator("canvas")).toHaveCount(2);
  await page.keyboard.press("Escape");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    history.getByRole("button", { name: "Download version 1" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("heads-of-terms.pdf");
});

test("finds the document from the firm-wide Documents page and global search", async () => {
  await page.keyboard.press("Escape"); // close the version history left open by the previous step
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Documents" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Documents" })).toBeVisible();
  await page.getByRole("searchbox", { name: /Search documents/ }).fill(TITLE);
  const table = page.getByRole("table", { name: "Documents" });
  await expect(table.getByRole("link", { name: TITLE })).toBeVisible();
  await expect(table.getByRole("link")).toHaveCount(1);

  await page
    .getByRole("combobox", { name: "Search matters, clients and documents" })
    .fill(TITLE.slice(0, 14));
  await page.getByRole("option", { name: new RegExp(`^${TITLE}`) }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Commercial Lease Agreement" }),
  ).toBeVisible();
});

test("renames, archives and restores the document; its versions are kept", async () => {
  const RENAMED = `${TITLE} (agreed)`;
  await row()
    .getByRole("button", { name: `More actions for ${TITLE}` })
    .click();
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  const edit = page.getByRole("dialog", { name: "Edit document details" });
  await edit.getByLabel("Title").fill("   ");
  await edit.getByRole("button", { name: "Save details" }).click();
  await expect(edit.getByText("Title is required")).toBeVisible();
  await edit.getByLabel("Title").fill(RENAMED);
  await edit.getByRole("button", { name: "Save details" }).click();
  await expect(edit).toBeHidden();
  const renamed = documents().getByRole("row").filter({ hasText: RENAMED });
  await expect(renamed).toContainText("v2");

  await renamed.getByRole("button", { name: `More actions for ${RENAMED}` }).click();
  await page.getByRole("menuitem", { name: "Archive document" }).click();
  const confirm = page.getByRole("alertdialog", { name: `Archive “${RENAMED}”?` });
  await confirm.getByRole("button", { name: "Archive document" }).click();
  await expect(confirm).toBeHidden();
  await expect(renamed).toHaveCount(0);

  await documents()
    .getByRole("button", { name: /Archived documents \(1\)/ })
    .click();
  const archived = documents().getByRole("list", { name: "Archived documents" });
  await expect(archived).toContainText(RENAMED);
  await expect(archived).toContainText("v2");
  await archived.getByRole("button", { name: "Restore" }).click();
  await expect(renamed).toContainText("v2");
  await expect(documents().getByRole("button", { name: /Archived documents/ })).toHaveCount(0);

  const activity = page.getByRole("region", { name: "Activity timeline" });
  await expect(activity).toContainText(`renamed “${TITLE}” to “${RENAMED}”`);
  await expect(activity).toContainText(`archived “${RENAMED}”`);
  await expect(activity).toContainText(`restored “${RENAMED}”`);
});
