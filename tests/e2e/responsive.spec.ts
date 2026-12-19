import { expect, type Page, test } from "@playwright/test";
import { E2E_ADMIN } from "./credentials";

test.use({ viewport: { width: 390, height: 844 } });

/** Fails if the page scrolls sideways at the current viewport width. */
async function expectNoHorizontalScroll(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} scrolls horizontally by ${overflow}px`).toBeLessThanOrEqual(0);
}

test("works on a phone: navigation sheet, search and matters list", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Long, unbreakable content is what pushes a layout wider than a phone: a long contact email
  // and an overdue task with a long title (it appears under "Needs attention" on the dashboard).
  const origin = new URL(page.url()).origin;
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, { data, headers: { Origin: origin } });
    expect(response.ok(), `${path} ${response.status()}`).toBeTruthy();
    return response.json();
  };
  const client = await post("/api/clients", {
    name: "Responsive Layout Verification Holdings International Ltd.",
    contactName: "Alexandria Montgomery-Fitzwilliam",
    contactTitle: "",
    email: "alexandria.montgomery-fitzwilliam.contracts@responsive-verification-holdings.example",
    phone: "",
    address: "",
  });
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const longMatter = await post("/api/matters", {
    clientId: client.id,
    title: "Cross-border supply chain restructuring and distribution agreement renegotiation",
    description: "",
    practiceArea: "Corporate",
    status: "OPEN",
    priority: "URGENT",
    openedOn: yesterday,
    keyDates: [],
  });
  await post(`/api/matters/${longMatter.id}/tasks`, {
    title:
      "Confirm the final engrossment schedule with landlord's counsel and circulate execution copies",
    dueOn: yesterday,
  });
  await page.reload();
  await expect(page.getByText(/Confirm the final engrossment schedule/).first()).toBeVisible();
  await expectNoHorizontalScroll(page, "Dashboard");

  // The sidebar collapses into a sheet behind the menu button.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Open navigation" }).click();
  const nav = page.getByRole("dialog", { name: "Navigation" });
  await nav.getByRole("link", { name: "Matters" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Matters" })).toBeVisible();
  await expect(nav).toBeHidden();

  await expect(
    page.getByRole("combobox", { name: "Search matters, clients and documents" }),
  ).toBeVisible();
  await expect(page.getByRole("table", { name: "Matters" })).toBeVisible();
  await expectNoHorizontalScroll(page, "Matters list");
  await page.screenshot({ path: "test-results/screens/mobile-matters.png", fullPage: true });

  await page.goto(`/matters/${longMatter.id}`);
  await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Activity timeline" })).toBeVisible();
  // Measure once the panels have real content, not loading skeletons.
  await expect(
    page.getByRole("region", { name: "Tasks" }).getByText(/Confirm the final engrossment/),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Activity timeline" })
      .getByText(/Matter opened by/)
      .first(),
  ).toBeVisible();
  await expectNoHorizontalScroll(page, "Matter workspace");
  await page.screenshot({ path: "test-results/screens/mobile-matter.png", fullPage: true });

  // The client link in the matter header leads to the client page, which must fit too.
  await page.locator('main a[href^="/clients/"]').first().click();
  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Matters", exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page, "Client detail");
});

test("every response carries the security headers (no framing, no sniffing)", async ({
  request,
}) => {
  for (const path of ["/login", "/sign/" + "A".repeat(43), "/upload/" + "A".repeat(43)]) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});
