import { expect, test } from "@playwright/test";

test("demo opens private daily graphs and keeps preferences across a reload", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded PostGIS pipeline",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Daily mean temperature" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Preferences", exact: true }).click();
  await page.getByLabel("Display name").fill("My study");
  await page.getByLabel("Metric", { exact: true }).selectOption("pm25");
  await page.getByLabel("History window").selectOption("14");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.getByRole("link", { name: "View updated overview" }).click();
  const chart = page.getByRole("region", { name: "Daily mean PM2.5" });
  for (const name of ["Scatter", "Area", "Bar", "Line"]) {
    await chart.getByRole("button", { name, exact: true }).click();
    await expect(
      chart.getByRole("img", { name: name + " chart in µg/m³" }),
    ).toBeVisible();
  }
  await chart.getByRole("button", { name: "Pie", exact: true }).click();
  await expect(chart.getByText("Coverage of 14 days")).toBeVisible();
  await expect(
    chart.getByRole("button", { name: /Missing days/ }),
  ).toBeVisible();
  await chart.getByRole("button", { name: "Line", exact: true }).click();
  await chart.getByRole("slider").press("End");
  await expect(chart.locator("output")).toContainText("µg/m³");
  await page.getByRole("link", { name: "Preferences", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("My study");
  await expect(page.getByLabel("History window")).toHaveValue("14");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in as user", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
});

test("a protected pipeline link survives sign-in, menu navigation and sign-out", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded PostGIS pipeline",
  );
  await page.route(
    "https://www.openstreetmap.org/export/embed.html?**",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Street map</title>",
      }),
  );
  // Simulate a bookmarked day outside the default page of recent summaries.
  await page.route("**/pipelines/summaries", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/workspace?view=pipeline&day=2026-12-04&source=cams-air");
  await expect(
    page.getByRole("navigation", { name: "Workspace sections" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Try a demo" }).click();
  const menu = page.getByRole("navigation", { name: "Workspace sections" });
  await expect(
    menu.getByRole("link", { name: "Data engineering" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Day (UTC)")).toHaveValue("2026-12-04");
  await expect(
    page.getByRole("button", { name: /Mean PM2.5/ }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: "Original JSON" })).toBeVisible();
  await menu.getByRole("link", { name: "City map" }).click();
  await expect(
    page.getByRole("heading", { name: "Study network" }),
  ).toBeVisible();
  await expect(page.getByText("synthetic geometry")).toHaveCount(2);
  await page.goBack();
  await expect(page.getByLabel("Day (UTC)")).toHaveValue("2026-12-04");
  const other = await context.newPage();
  await other.goto("/workspace?view=settings");
  await expect(
    other.getByRole("button", { name: "Save preferences" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    other.getByRole("button", { name: "Sign in as user", exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/view=map/);
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
});

test("overview handles loading, failure, empty history and expired sessions", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the local account service",
  );
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let state = "wait";
  await page.route("**/api/v1/analytics/history", async (route) => {
    if (state === "wait") {
      await gate;
      await route.fulfill({
        status: 503,
        json: { detail: "History is unavailable." },
      });
    } else if (state === "empty")
      await route.fulfill({
        json: {
          unit: "°C",
          days: 7,
          source_id: "open-meteo-weather",
          provenance: "modelled",
          series: [],
        },
      });
    else
      await route.fulfill({ status: 401, json: { detail: "Session ended." } });
  });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Try a demo" }).click();
  try {
    await expect(
      page.getByRole("status").filter({ hasText: "Loading daily history" }),
    ).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole("alert")).toContainText(
    "History is unavailable.",
  );
  state = "empty";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(
    page.getByText("No accepted days for this metric yet."),
  ).toBeVisible();
  await expect(page.getByText("Hourly coverage", { exact: true })).toHaveCount(
    0,
  );
  state = "expired";
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Sign in as user", exact: true }),
  ).toBeVisible();
});
