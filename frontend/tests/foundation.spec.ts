import { expect, test } from "@playwright/test";

// Exercise the host UI independently of the public map service in CI.
test.beforeEach(async ({ page }) => {
  await page.route(
    "https://www.openstreetmap.org/export/embed.html?**",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Map provider</title>",
      }),
  );
});

test("browse the API catalog and inspect attribution", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("API online")).toBeVisible();
  await expect(page.locator("#registry .card")).toHaveCount(3);
  await page.getByLabel("Domain").selectOption("environment");
  await expect(page.locator("#registry .card")).toHaveCount(1);
  await page.locator("summary").click();
  await expect(page.getByText("Last ingestion", { exact: true })).toBeVisible();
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

test("trace a Gold mean to hourly values and original bytes", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded PostGIS pipeline",
  );
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Pipeline evidence" });
  await panel.getByLabel("Day (UTC)").selectOption("2026-12-04");
  await panel.getByRole("button", { name: /Mean temperature/ }).click();
  await expect(
    panel.getByRole("heading", { name: "How this mean was calculated" }),
  ).toBeVisible();
  await expect(panel.getByText(/÷ 24 = 22.84 °C/)).toBeVisible();
  await panel.getByText("Silver hourly records (24)").click();
  await expect(panel.getByText("23:00", { exact: true })).toBeVisible();
  const url = await panel
    .getByRole("link", { name: "Original JSON" })
    .getAttribute("href");
  const original = await page.request.get(url!);
  expect(original.ok()).toBeTruthy();
  expect((await original.json()).hourly.temperature_2m).toHaveLength(24);
  await expect(panel.getByText("Missing values: 0 flagged")).toBeVisible();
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
  const map = page.getByRole("region", { name: "Bengaluru street map" });
  await expect(map.locator("iframe")).toHaveAttribute(
    "src",
    /export\/embed\.html\?bbox=77\.570,12\.963,77\.620,12\.987&layer=mapnik$/,
  );
  await expect(
    map.getByRole("link", { name: "Open larger map" }),
  ).toHaveAttribute("href", /#map=14\/12\.975\/77\.595$/);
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
