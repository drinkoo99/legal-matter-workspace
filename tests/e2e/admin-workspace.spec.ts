import { expect, type Page, test } from "@playwright/test";
import { E2E_ADMIN } from "./credentials";

// One administrator journey through the workspace, in order: each step builds on the previous.
test.describe.configure({ mode: "serial" });

const stamp = Date.now().toString(36).toUpperCase();
const CLIENT = `Ashby Marine ${stamp} Ltd.`;
const MATTER = `Vessel Charter ${stamp}`;
const TASK = `Review charter party ${stamp}`;
const NOTE = `Owner prefers BIMCO terms ${stamp}`;

let page: Page;

// Next.js keeps recently visited pages mounted but hidden, so text checks target the
// matter workspace's own timeline region.
const timeline = () => page.getByRole("region", { name: "Activity timeline" });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});
test.afterAll(async () => {
  await page.close();
});

test("redirects to sign-in and rejects a wrong password", async () => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "The email or password is incorrect." }),
  ).toBeVisible();
});

test("signs in and shows the dashboard with real figures", async () => {
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /Good (morning|afternoon|evening), Eleanor/,
  );
  // The seed has 12 open matters (14 in total, one on hold and one closed).
  await expect(page.getByRole("link", { name: "Open matters" })).toBeVisible();
  await expect(page.locator("dl > div").filter({ hasText: "Open matters" })).toContainText("12");
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/dashboard.png", fullPage: true });
});

test("creates a client", async () => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Clients" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Clients" })).toBeVisible();
  await page.getByRole("button", { name: "New client" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New client" });
  // Client-side validation first.
  await dialog.getByRole("button", { name: "Add client" }).click();
  await expect(dialog.getByText("Client name is required")).toBeVisible();

  await dialog.getByLabel("Client name").fill(CLIENT);
  await dialog.getByLabel("Contact name").fill("Imogen Ashby");
  await dialog.getByLabel("Contact title (optional)").fill("Director");
  await dialog.getByLabel("Email").fill("i.ashby@ashbymarine.example");
  await dialog.getByLabel("Phone (optional)").fill("+44 20 7946 0101");
  await dialog.getByRole("button", { name: "Add client" }).click();

  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: CLIENT })).toBeVisible();
  await expect(page.getByText("No matters for this client")).toBeVisible();
});

test("opens a matter for the client and lands in its workspace", async () => {
  await page.getByRole("button", { name: "New matter" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New matter" });
  await dialog.getByLabel("Matter title").fill(MATTER);
  await dialog.getByLabel("Practice area").fill("Shipping");
  await dialog.getByRole("combobox", { name: "Priority" }).click();
  await page.getByRole("option", { name: "High" }).click();
  await dialog.getByLabel("Overview", { exact: false }).fill("Time charter of a bulk carrier.");
  await dialog.getByRole("button", { name: "Add key date" }).click();
  await dialog.getByLabel("Key date 1 label").fill("Delivery deadline");
  await dialog.getByLabel("Key date 1 date").fill("2027-03-01");
  await dialog.getByRole("button", { name: "Open matter" }).click();

  await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: MATTER })).toBeVisible();
  // The server assigned the next reference after the seeded MAT-2026-014.
  await expect(page.getByText(/^MAT-\d{4}-0(1[5-9]|[2-9]\d)$/).first()).toBeVisible();
  await expect(page.getByText("Delivery deadline")).toBeVisible();
  await expect(timeline().getByText("Matter opened by Eleanor Vance")).toBeVisible();
});

test("creates and completes a task", async () => {
  await page.getByRole("button", { name: "Add task" }).click();
  const form = page.getByRole("form", { name: "New task" });
  await form.getByLabel("Task").fill(TASK);
  await form.getByLabel("Due").fill("2027-01-15");
  await form.getByRole("button", { name: "Add task" }).click();

  const checkbox = page.getByRole("checkbox", { name: `Mark “${TASK}” complete` });
  await expect(checkbox).toBeVisible();
  await expect(page.getByText("Due 15 Jan 2027")).toBeVisible();
  await checkbox.click();
  await expect(page.getByRole("checkbox", { name: `Reopen “${TASK}”` })).toBeChecked();
  await expect(timeline().getByText(`Eleanor Vance completed “${TASK}”`)).toBeVisible();
});

test("adds an internal note", async () => {
  await page.getByRole("button", { name: "Add note" }).click();
  const form = page.getByRole("form", { name: "New note" });
  await form.getByLabel("Note").fill(NOTE);
  await form.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(page.getByText("Internal to the firm — never shown to clients.")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/matter-workspace.png", fullPage: true });
});

test("searches and filters the matters list on the server", async () => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Matters" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Matters" })).toBeVisible();
  const table = page.getByRole("table", { name: "Matters" });
  await expect(table.getByRole("link", { name: MATTER })).toBeVisible();

  await page.getByRole("searchbox", { name: /Search matters/ }).fill("share purchase");
  await expect(page).toHaveURL(/q=share\+purchase/);
  await expect(table.getByRole("link")).toHaveCount(1);
  await expect(table.getByRole("link", { name: "Share Purchase" })).toBeVisible();

  await page.getByRole("searchbox", { name: /Search matters/ }).fill("");
  await expect(page).not.toHaveURL(/q=/);
  await page.getByRole("combobox", { name: "Filter by status" }).click();
  await page.getByRole("option", { name: "On hold" }).click();
  await expect(page).toHaveURL(/status=ON_HOLD/);
  await expect(table.getByRole("link", { name: "Share Purchase" })).toBeVisible();
  await expect(table.getByRole("link", { name: MATTER })).toHaveCount(0);
  await page.screenshot({ path: "test-results/screens/matters-filtered.png", fullPage: true });
});

test("uses global search to jump to a client", async () => {
  await page.getByRole("combobox", { name: "Search matters, clients and documents" }).fill("Ashby");
  // Results list the new matter (with the client as its detail line) and the client itself.
  await page.getByRole("option", { name: `${CLIENT} Imogen Ashby` }).click();
  await expect(page.getByRole("heading", { level: 1, name: CLIENT })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(MATTER) })).toBeVisible();
});

test("signs out and the old session no longer works", async () => {
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name.endsWith("docket_session"));
  expect(session, "session cookie").toBeDefined();
  expect(session!.httpOnly).toBe(true);
  expect(session!.sameSite).toBe("Lax");

  await page.getByRole("button", { name: "Account: Eleanor Vance" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/matters");
  await expect(page).toHaveURL(/\/login\?next=%2Fmatters/);

  // Replaying the old cookie is rejected: the session was revoked on the server.
  const replay = await page.request.get("/api/dashboard", {
    headers: { cookie: `${session!.name}=${session!.value}` },
  });
  expect(replay.status()).toBe(401);
});
