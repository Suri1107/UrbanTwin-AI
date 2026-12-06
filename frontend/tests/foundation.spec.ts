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
  const profile = panel.getByRole("slider", { name: "Explore hourly values" });
  await profile.focus();
  await profile.press("End");
  await expect(profile).toHaveAttribute("aria-valuetext", /23:00 UTC · .+ °C/);
  await profile.press("ArrowLeft");
  await expect(profile).toHaveAttribute("aria-valuetext", /22:00 UTC · .+ °C/);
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

test("city rotates on entry and responds to pause, camera buttons and drag", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const canvas = page.locator("canvas");
  const pixels = () => canvas.evaluate((c) => c.toDataURL());
  await page.getByRole("button", { name: "Pause rotation" }).waitFor();
  const first = await pixels();
  await expect.poll(async () => (await pixels()) !== first).toBe(true);
  await page.getByRole("button", { name: "Pause rotation" }).click();
  const stopped = await pixels();
  await page.waitForTimeout(150);
  expect((await pixels()) === stopped).toBe(true);
  await page.getByRole("button", { name: "Turn model right" }).click();
  const turned = await pixels();
  expect(turned !== stopped).toBe(true);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2);
  await page.mouse.up();
  expect((await pixels()) !== turned).toBe(true);
  await page.getByRole("button", { name: "Resume rotation" }).click();
  await expect(
    page.getByRole("button", { name: "Pause rotation" }),
  ).toBeVisible();
});

test("mobile reduced-motion view starts still and links to the street map", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Resume rotation" }),
  ).toBeVisible();
  const canvas = page.locator("canvas");
  const before = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(150);
  expect(
    await canvas.evaluate((c, prior) => c.toDataURL() === prior, before),
  ).toBe(true);
  await page.getByRole("link", { name: "Street map", exact: true }).click();
  await expect(page).toHaveURL(/#street-map$/);
});
