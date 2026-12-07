import { test, expect } from "@playwright/test";
test("compare rainfall scenarios, missing data and US AQI on mobile", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires a demo account and seeded archive",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/v1/environment", async (route) => {
    const res = await route.fetch();
    const data = await res.json();
    const times = Array.from(
      { length: 24 },
      (_, i) => "2026-12-07T" + String(i).padStart(2, "0") + ":00",
    );
    for (const f of Object.values(data.feeds) as {
      feed: string;
      locations: Record<string, unknown>;
    }[]) {
      const values = Object.fromEntries(
        Object.entries(data.fields)
          .filter(([, meta]) => (meta as { feed: string }).feed === f.feed)
          .map(([k]) => [
            k,
            times.map(() =>
              k === "precipitation" ? 0 : k === "us_aqi" ? 82 : 12,
            ),
          ]),
      );
      f.locations = { "City centre": { grid: [12.97, 77.59], times, values } };
    }
    data.now = "2026-12-07T12:35:00Z";
    await route.fulfill({ response: res, json: data });
  });
  await page.goto("/workspace?view=environment");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Waterlogging sensitivity" }),
  ).toBeVisible();
  await expect(page.getByText("Baseline · Low · 0 mm excess")).toBeVisible();
  await page.getByRole("slider", { name: "Additional rainfall" }).press("End");
  await expect(
    page.getByText("Scenario · High · 32.4 mm excess"),
  ).toBeVisible();
  await page.getByLabel("Environmental metric").selectOption("us_aqi");
  await expect(
    page.getByRole("img", { name: "Bar chart in USAQI" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Inspect Whitefield" }).press("Enter");
  await expect(
    page.getByText("No values available for this metric and day."),
  ).toBeVisible();
  await expect(
    page.getByText("Baseline · Unavailable · Unavailable"),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
});
