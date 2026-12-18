import { startTestSession } from "./testSession";
import { test, expect } from "@playwright/test";
test("travel tools use the signed-in profile", async ({ page }) => {
  test.skip(process.env.URBANTWIN_GUIDE_TESTS !== "1");
  await page.goto("/workspace?view=emergency");
  await startTestSession(page);
  await expect(page.locator('a[href="tel:112"]')).toBeVisible();
  await page
    .getByRole("combobox", { name: "Metro station" })
    .selectOption("majestic");
  await expect(page.locator(".journey-row").first()).toBeVisible();
  await page.locator(".journey-row").first().click();
  await expect(page.locator(".trip-options b")).toHaveCount(2, {
    timeout: 30000,
  });
  await page.locator(".begin-trip").click();
  await expect(page.locator(".trip-step")).toContainText("Step 1");
  await page
    .locator(".trip-options")
    .first()
    .getByRole("button", { name: /Vehicle/ })
    .click();
  await expect(page.locator(".begin-trip")).toBeVisible();
  await page.locator(".begin-trip").click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator(".trip-step")).toContainText("Step 2");
  await page.goto("/workspace?view=saved");
  await page
    .getByRole("combobox", { name: "Metro station" })
    .selectOption({ index: 1 });
  await page
    .getByRole("combobox", { name: "Destination (optional)" })
    .selectOption({ index: 2 });
  await page.getByRole("button", { name: "Save favourite" }).click();
  await expect(page.locator(".journey-row a")).toBeVisible();
  await page.reload();
  await expect(page.locator(".journey-row a")).toHaveAttribute(
    "href",
    /from=.+&to=.+/,
  );
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator(".journey-row")).toHaveCount(0);
  await page.goto("/workspace?view=language");
  await page.getByRole("button", { name: "ಕನ್ನಡ" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "kn");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "kn");
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
});
