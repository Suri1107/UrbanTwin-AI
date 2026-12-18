import { startTestSession } from "./testSession";
import { test, expect } from "@playwright/test";
test.use({ timezoneId: "America/Los_Angeles" });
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
      (_, i) => "2026-12-08T" + String(i).padStart(2, "0") + ":00",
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
            times.map((_, i) =>
              k === "temperature_2m"
                ? 15.3 + i
                : k === "precipitation"
                  ? 0
                  : k === "us_aqi"
                    ? 82
                    : 12,
            ),
          ]),
      );
      f.locations = { "City centre": { grid: [12.97, 77.59], times, values } };
    }
    data.now = "2026-12-08T01:15:00Z";
    await route.fulfill({ response: res, json: data });
  });
  await page.goto("/workspace?view=environment");
  await startTestSession(page);
  await page.getByText(/Saved hourly study · Charts/).click();
  await expect(
    page.getByRole("heading", { name: "Waterlogging sensitivity" }),
  ).toBeVisible();
  const day = page.getByLabel("Model day (IST)");
  const hour = page.getByLabel("Model hour (IST)");
  const conditions = page.locator(".env-conditions");
  await expect(conditions.locator(".wind-light")).toHaveCSS(
    "animation-name",
    "breeze",
  );
  await expect(conditions.locator(".wind-light")).toHaveCSS(
    "animation-direction",
    "reverse",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(conditions.locator(".wind-light")).toBeHidden();
  const reading = page.locator(".series-chart output");
  await expect(day).toHaveValue("2026-12-08");
  await expect(hour.locator("option:checked")).toHaveText("06:30");
  await expect(conditions).toContainText("8 Dec 2026, 06:30 IST");
  await expect(conditions).toContainText("16.3 °C");
  await expect(reading).toHaveText("06:30 IST · 16.3 °C");
  await hour.selectOption({ label: "23:30" });
  await expect(reading).toHaveText("23:30 IST · 33.3 °C");
  await day.selectOption("2026-12-09");
  await expect(hour.locator("option:checked")).toHaveText("00:30");
  await expect(conditions).toContainText("9 Dec 2026, 00:30 IST");
  await expect(conditions).toContainText("34.3 °C");
  await expect(reading).toHaveText("00:30 IST · 34.3 °C");
  await page.getByRole("button", { name: "Pie", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "Coverage of 24 IST hours" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Missing hours/ }),
  ).toContainText("19");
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
