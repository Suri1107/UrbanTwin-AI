import { test, expect } from "@playwright/test";

test("current locality cards separate probability and accumulation and never keep the last place on failure", async ({
  page,
}) => {
  test.skip(process.env.URBANTWIN_SPATIAL_TESTS !== "1", "Requires demo login");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date("2026-12-13T11:54:00+05:30"));
  await page.route("**/environment/station?**", (r) =>
    r.fulfill({ json: { observation: null } }),
  );
  await page.route("**/city/tiles/places", (r) =>
    r.fulfill({ json: [{ name: "Kengeri", point: [77.4843, 12.923] }] }),
  );
  let offline = false;
  await page.route("**/environment/current", (r) => {
    const { latitude, longitude } = r.request().postDataJSON();
    if (offline)
      return r.fulfill({ status: 503, json: { detail: "No fresh data" } });
    const kengeri = latitude === 12.923 && longitude === 77.4843;
    return r.fulfill({
      json: {
        provider: "Open-Meteo",
        time: "2026-12-13T06:15:00Z",
        checked_at: "2026-12-13T06:24:00Z",
        interval_seconds: 900,
        temperature: kengeri ? 26.2 : 24.3,
        humidity: kengeri ? 47 : 60,
        speed: kengeri ? 8.1 : 7.4,
        chance: kengeri ? 20 : null,
        amount: 0,
      },
    });
  });
  await page.goto("/workspace?view=environment");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const card = page.locator(".weather-now");
  const value = (k: string) => card.locator("[data-metric=" + k + "] strong");
  await expect(value("chance")).toHaveText("—");
  await expect(page.locator(".env-conditions")).toHaveCount(0);
  const find = page.getByLabel("Find a locality");
  await find.fill("Kengeri");
  await expect(page.getByRole("button", { name: /^Kengeri ·/ })).toHaveCount(1);
  await find.press("Enter");
  await expect(page.getByLabel("Neighbourhood", { exact: true })).toHaveValue(
    "Kengeri",
  );
  await expect(card.locator(".weather-stamp")).toContainText("11:45 IST");
  for (const [k, text] of Object.entries({
    temperature: "26.2 °C",
    humidity: "47 %",
    speed: "8.1 km/h",
    chance: "20 %",
    amount: "0 mm",
  })) {
    await expect(value(k)).toHaveText(text);
  }
  await expect(card.getByText("Last 15 min")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  offline = true;
  await page.getByRole("button", { name: "Refresh weather" }).click();
  await expect(card.getByText(/Last successful lookup/)).toBeVisible();
  await find.fill("13.0111, 77.6123");
  await find.press("Enter");
  await expect(card.getByText(/No saved sample/)).toBeVisible();
  await expect(card.locator(".weather-metrics")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
});
