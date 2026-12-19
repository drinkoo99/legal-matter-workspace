import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { E2E_ADMIN } from "./credentials";

/**
 * Automated WCAG 2.1 A/AA checks (axe-core) on every main screen, signed in and public. Serious
 * and critical violations fail the test; the full list is printed to help fix them.
 */
async function expectAccessible(page: Page, label: string) {
  // Let data load and transitions settle so axe sees the real content.
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  const summary = blocking.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  expect(summary, `${label}: accessibility violations`).toEqual([]);
}

const UNKNOWN_TOKEN = "A".repeat(43);

test("public pages pass automated accessibility checks", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expectAccessible(page, "login");

  await page.goto(`/upload/${UNKNOWN_TOKEN}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectAccessible(page, "client upload (unknown link)");

  await page.goto(`/sign/${UNKNOWN_TOKEN}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectAccessible(page, "client signing (unknown link)");
});

test("admin screens pass automated accessibility checks", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectAccessible(page, "dashboard");

  for (const [path, label] of [
    ["/matters", "matters"],
    ["/clients", "clients"],
    ["/documents", "documents"],
    ["/notifications", "notifications"],
    ["/emails", "email log"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page, label);
  }

  // A matter workspace with its tasks, notes, documents, requests and activity.
  await page.goto("/matters");
  await page
    .getByRole("link", { name: /Commercial Lease Agreement/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
  await expectAccessible(page, "matter workspace");
});
