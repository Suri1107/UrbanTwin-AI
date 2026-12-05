import { expect, test } from "@playwright/test";

test("browse the API catalog and inspect attribution", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("API online")).toBeVisible();
  await expect(page.locator("#registry .card")).toHaveCount(3);
  await page.getByLabel("Domain").selectOption("environment");
  await expect(page.locator("#registry .card")).toHaveCount(1);
  await page.locator("summary").click();
  await expect(page.getByText("Awaiting first run")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Source and licence/ }),
  ).toHaveAttribute("href", /air-quality-api$/);
  await page.getByRole("link", { name: "API docs" }).click();
  await expect(page).toHaveURL(/\/api\/docs$/);
});

test("recover after an unavailable API", async ({ page }) => {
  await page.route("**/api/v1/health", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("API unavailable")).toBeVisible();
  await page.unroute("**/api/v1/health");
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("API online")).toBeVisible();
});

test("mobile layout fits and source navigation works", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.getByText("API online")).toBeVisible();
  await page.getByRole("link", { name: "Explore sources" }).click();
  await expect(page).toHaveURL(/#registry$/);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByText("Weather fields", { exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Source and licence/ }),
  ).toBeVisible();
});

test("overview displays the backend snapshot", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByText("API online")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bengaluru." })).toBeVisible();
  if (process.env.URBANTWIN_SPATIAL_TESTS === "1") {
    const network = page.getByRole("region", { name: "Study network" });
    await expect(network.getByText("synthetic geometry")).toHaveCount(2);
    await expect(network.getByText(/3 road segments/)).toHaveCount(2);
  }
  if (process.env.URBANTWIN_SCREENSHOT) {
    await page.screenshot({
      path: process.env.URBANTWIN_SCREENSHOT,
      fullPage: true,
    });
  }
});
