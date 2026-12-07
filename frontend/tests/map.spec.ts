import { expect, test } from "@playwright/test";

test("inspect and filter study geometry, change perspective and reset the map on mobile", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the spatial database",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=map");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page.getByRole("combobox", { name: "Map coverage" }).selectOption("");
  const twin = page.getByRole("region", {
    name: "Interactive geospatial twin",
  });
  const selection = twin.getByRole("combobox", {
    name: "Map feature",
    exact: true,
  });
  await expect(selection).toBeVisible({ timeout: 15000 });
  await page
    .getByRole("combobox", { name: "Map coverage" })
    .selectOption("demo-west");
  await expect(selection.locator('option[value="demo-east"]')).toHaveCount(0);
  await selection.selectOption("demo-west");
  await expect(
    twin.getByRole("heading", { name: "West study cell" }),
  ).toBeVisible();
  await expect(twin.getByText(/m² in study extent/)).toBeVisible();
  await twin.getByLabel("Study zones", { exact: true }).uncheck();
  await expect(twin.locator('[data-feature="demo-west"]')).toHaveCount(0);
  await expect(selection).toHaveValue("");
  await twin.getByLabel("Modelled field").selectOption("open-meteo-weather");
  await expect(
    twin.getByRole("link", { name: /Inspect inputs/ }),
  ).toHaveAttribute("href", /source=open-meteo-weather/);
  await twin.getByRole("button", { name: "2D", exact: true }).click();
  await expect(twin.getByLabel("Map tilt")).toHaveValue("0");
  await twin.getByRole("button", { name: "3D", exact: true }).click();
  await expect(twin.getByLabel("Map tilt")).toHaveValue("40");
  await twin.getByLabel("Map rotation").press("ArrowRight");
  await expect(twin.getByLabel("Map rotation")).toHaveValue("5");
  await twin.getByRole("button", { name: "Zoom in" }).click();
  const svg = twin.getByRole("group", { name: /Study map/ });
  await svg.press("ArrowLeft");
  await twin.getByRole("button", { name: "Reset map view" }).click();
  await expect(twin.getByLabel("Map rotation")).toHaveValue("0");
  await expect(twin.getByLabel("Map tilt")).toHaveValue("0");
  await twin.getByLabel("Study zones", { exact: true }).check();
  await expect(svg.locator('[data-feature="demo-west"] path')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("a tagged building rises in 3D and returns to its footprint in 2D", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires study geometry",
  );
  await page.route("**/api/v1/city/map", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.features = data.features.filter(
      (f: { properties: { kind: string } }) => f.properties.kind === "zone",
    );
    data.features.push({
      type: "Feature",
      id: "test-building",
      properties: {
        kind: "building",
        name: "Test library",
        source: "Browser test fixture",
        class: "library",
        height_m: 10,
        height_basis: "Fixture height",
        area_m2: 100,
        length_m: null,
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [77.584, 12.974],
            [77.585, 12.974],
            [77.585, 12.975],
            [77.584, 12.975],
            [77.584, 12.974],
          ],
        ],
      },
    });
    await route.fulfill({ response, json: data });
  });
  await page.goto("/workspace?view=map");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page.getByRole("combobox", { name: "Map coverage" }).selectOption("");
  const twin = page.getByRole("region", {
    name: "Interactive geospatial twin",
  });
  const shapes = twin.locator('[data-feature="test-building"] path');
  const windows = twin.locator(
    '[data-feature="test-building"] rect[fill^="url("]',
  );
  await expect(shapes).toHaveCount(5);
  await expect(windows).toHaveCount(4);
  await shapes.last().click();
  await expect(
    twin.getByRole("heading", { name: "Test library" }),
  ).toBeVisible();
  await expect(twin.getByText("10 m · Fixture height")).toBeVisible();
  await twin.getByRole("button", { name: "2D", exact: true }).click();
  await expect(shapes).toHaveCount(1);
  await expect(windows).toHaveCount(0);
  await twin.getByRole("button", { name: "3D", exact: true }).click();
  await expect(shapes).toHaveCount(5);
  await page.getByRole("button", { name: "Sign out" }).click();
});
