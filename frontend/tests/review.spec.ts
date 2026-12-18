import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded workspace",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("mobile navigation keeps the current section in view and reaches every tab", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 375, height: 812 });
  // The layout check must work when providers cannot be reached.
  await page.route("**/api/v1/environment/current", (r) =>
    r.fulfill({ status: 503 }),
  );
  await page.route("**/api/v1/environment/station?**", (r) =>
    r.fulfill({ json: { observation: null } }),
  );
  await page.route("**/api/v1/city/tiles/source", (r) =>
    r.fulfill({ status: 503 }),
  );
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const nav = page.getByRole("navigation", { name: "Workspace sections" });
  const links = nav.getByRole("link");
  await expect(links).toHaveCount(17);
  const labels = await links.allTextContents();
  await page.getByRole("button", { name: "Next sections" }).click();
  await expect
    .poll(() => nav.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Previous sections" }).click();
  await expect.poll(() => nav.evaluate((el) => el.scrollLeft)).toBe(0);
  for (const [index, label] of labels.entries()) {
    if (index)
      await nav.getByRole("link", { name: label, exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: index ? label : "Command centre",
        level: 1,
        exact: true,
      }),
    ).toBeVisible();
    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveText(label);
    await expect(current).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator(".command-main .loading-panel")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    if (
      ![
        "City map",
        "Namma Metro",
        "Metro Guide",
        "Traffic intelligence",
      ].includes(label)
    ) {
      expect(
        await page.evaluate(() =>
          performance
            .getEntriesByType("resource")
            .some((item) => /\/(maplibre-gl|landscape)-/.test(item.name)),
        ),
      ).toBe(false);
    }
  }
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("the city overview prioritises Bengaluru above its road network", async ({
  page,
}) => {
  const source = await page.request.get("/api/v1/city/tiles/source");
  test.skip(
    !source.ok() || (await source.json()).mode !== "local",
    "Needs the local Bengaluru street archive",
  );
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/workspace?view=map");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const city = page.getByRole("region", { name: "Citywide Bengaluru map" });
  const canvas = city.locator(".city-canvas canvas");
  await expect(canvas).toBeVisible();
  await expect(city.locator(".city-notice")).toHaveCount(0, { timeout: 15000 });
  // The city label sits slightly west and south of the fitted bounds' centre.
  const box = await canvas.boundingBox();
  await canvas.click({
    position: { x: box!.width * 0.47, y: box!.height * 0.517 },
  });
  await expect(city.locator(".city-inspector strong")).toHaveText("Bengaluru");
  await expect(city.locator(".city-inspector")).toContainText("Place");
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("citywide 3D opens buildings and a new destination clears the previous point", async ({
  page,
}) => {
  const source = await page.request.get("/api/v1/city/tiles/source");
  test.skip(
    !source.ok() || (await source.json()).mode !== "local",
    "Needs the local Bengaluru street archive",
  );
  await page.goto("/workspace?view=map");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const city = page.getByRole("region", { name: "Citywide Bengaluru map" });
  const canvas = city.locator(".city-canvas canvas");
  await expect(canvas).toBeVisible();
  await expect(city.locator(".city-notice")).toHaveCount(0, { timeout: 15000 });
  const textures = page.waitForEvent("worker", (worker) =>
    worker.url().includes("buildingTiles.worker"),
  );
  await city.getByRole("button", { name: "3D", exact: true }).click();
  await textures;
  await expect(
    city.getByRole("combobox", { name: "Go to neighbourhood" }),
  ).toHaveValue("City centre");
  await expect(
    city.getByRole("button", { name: "3D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(city.locator(".city-notice")).toHaveCount(0, { timeout: 15000 });
  await canvas.click();
  await expect(city.locator(".weather-point-marker")).toHaveCount(1);
  await city
    .getByRole("combobox", { name: "Go to neighbourhood" })
    .selectOption("Whitefield");
  await expect(city.locator(".weather-point-marker")).toHaveCount(0);
  await expect(
    city.getByRole("link", { name: /Plan a drive from Whitefield/ }),
  ).toHaveAttribute("href", /from=77.7497,12.9696/);
  await expect(city.locator(".city-notice")).toHaveCount(0, { timeout: 15000 });
  await city.getByRole("button", { name: "Fit entire city" }).click();
  await expect(
    city.getByRole("button", { name: "2D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(city.locator(".city-notice")).toHaveCount(0, { timeout: 15000 });
  await page.getByRole("button", { name: "Sign out" }).click();
});
