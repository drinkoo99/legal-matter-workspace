import { expect, test } from "@playwright/test";
import { E2E_ADMIN } from "./credentials";

test.use({ viewport: { width: 390, height: 844 } });

test("works on a phone: navigation sheet, search and matters list", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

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
  // No horizontal page scroll at phone width.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/screens/mobile-matters.png", fullPage: true });

  await page.getByRole("table", { name: "Matters" }).getByRole("link").first().click();
  await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/mobile-matter.png", fullPage: true });
});
