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
  await page.goto("/city");
  await expect(page.getByText("API online")).toBeVisible();
  await expect(page.locator("#registry .card")).toHaveCount(4);
  await page.getByLabel("Domain").selectOption("environment");
  await expect(page.locator("#registry .card")).toHaveCount(1);
  await page.locator("#registry summary").click();
  await expect(page.getByText("Last ingestion", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Source and licence/ }),
  ).toHaveAttribute("href", /air-quality-api$/);
  await page.getByRole("link", { name: "API docs" }).click();
  await expect(page).toHaveURL(/\/api\/docs$/);
});

test("recover after an unavailable API", async ({ page }) => {
  await page.route("**/api/v1/health", (route) => route.abort());
  await page.goto("/city");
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
  await page.goto("/city");
  const panel = page.getByRole("region", { name: "Pipeline evidence" });
  await panel.getByLabel("Day (UTC)").selectOption("2026-12-04");
  await panel.getByRole("button", { name: /Mean temperature/ }).click();
  await expect(
    panel.getByRole("heading", { name: "How this mean was calculated" }),
  ).toBeVisible();
  await expect(panel.getByText(/÷ 24 = 22.84 °C/)).toBeVisible();
  const profile = panel.getByRole("slider", { name: "Explore hourly values" });
  await profile.focus();
  await profile.press("End");
  await expect(profile).toHaveAttribute("aria-valuetext", /23:00 UTC · .+ °C/);
  await profile.press("ArrowLeft");
  await expect(profile).toHaveAttribute("aria-valuetext", /22:00 UTC · .+ °C/);
  for (const view of ["Line", "Scatter", "Area", "Bar"]) {
    await panel.getByRole("button", { name: view, exact: true }).click();
    await expect(
      panel.getByRole("img", { name: view + " chart in °C" }),
    ).toBeVisible();
    await expect(profile).toHaveAttribute("aria-valuetext", /22:00 UTC/);
  }
  await panel.getByRole("button", { name: "Pie", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: /00–05 UTC.*6 · 25%/ }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /Missing hours.*0 · 0%/ }),
  ).toBeVisible();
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
  await page.goto("/city");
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
  await page.goto("/city");
  await expect(page.getByText("API online")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bengaluru." })).toBeVisible();
  const map = page.getByRole("region", { name: "Bengaluru street map" });
  await expect(map.locator("iframe")).toHaveAttribute(
    "src",
    /export\/embed\.html\?bbox=77\.34,12\.73,77\.90,13\.24&layer=mapnik$/,
  );
  await expect(
    map.getByRole("link", { name: "Open larger map" }),
  ).toHaveAttribute("href", /#map=10\/12\.986\/77\.620$/);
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

test("city orbits freely, follows a drag and resumes on release without a toolbar", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/city");
  const stage = page.locator(".city-stage");
  await expect(stage.getByRole("button")).toHaveCount(0);
  await expect(stage.getByText("Drag to rotate")).toHaveCount(0);
  const canvas = stage.locator("canvas");
  const pixels = () => canvas.evaluate((c) => c.toDataURL());
  const bounds = (await canvas.boundingBox())!;
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2;
  const first = await pixels();
  await expect.poll(async () => (await pixels()) !== first).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const held = await pixels();
  await page.waitForTimeout(150);
  expect((await pixels()) === held).toBe(true);
  await page.mouse.move(x + 50, y);
  const turned = await pixels();
  expect(turned !== held).toBe(true);
  await page.mouse.up();
  await expect.poll(async () => (await pixels()) !== turned).toBe(true);
});

test("mobile reduced-motion view starts still and links to the street map", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/city");
  await expect(page.locator("canvas")).toBeVisible();
  const canvas = page.locator("canvas");
  const before = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(150);
  expect(
    await canvas.evaluate((c, prior) => c.toDataURL() === prior, before),
  ).toBe(true);
  await canvas.focus();
  await canvas.press("ArrowRight");
  expect(
    await canvas.evaluate((c, prior) => c.toDataURL() !== prior, before),
  ).toBe(true);
  await page.getByRole("link", { name: "Street map", exact: true }).click();
  await expect(page).toHaveURL(/#street-map$/);
});
