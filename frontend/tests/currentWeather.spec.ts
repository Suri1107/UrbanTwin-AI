import { startTestSession } from "./testSession";
import { test, expect } from "@playwright/test";

test("WeatherAPI labels hourly rain separately from the current sample", async ({
  page,
}) => {
  test.skip(process.env.URBANTWIN_SPATIAL_TESTS !== "1", "Requires demo login");
  await page.route("**/environment/current", (r) =>
    r.fulfill({
      json: {
        provider: "WeatherAPI.com",
        temperature: 24,
        humidity: 50,
        speed: 14,
        amount: 0,
        chance: 8,
        location_km: 2.6,
        chance_start: "2026-12-19T04:30:00Z",
        time: "2026-12-19T05:15:00Z",
        checked_at: "2026-12-19T05:24:00Z",
      },
    }),
  );
  await page.goto("/workspace?view=environment#point=77.4843,12.923");
  await startTestSession(page);
  const card = page.locator(".weather-now");
  await expect(card).toContainText("Powered by WeatherAPI.com");
  await expect(card).toContainText("2.6 km from selection");
  await expect(card.locator('[data-metric="chance"]')).toContainText(
    "Hour starting",
  );
  await expect(card.locator('[data-metric="amount"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("current locality cards show probability without accumulation and never keep the last place on failure", async ({
  page,
}) => {
  test.skip(process.env.URBANTWIN_SPATIAL_TESTS !== "1", "Requires demo login");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date("2026-12-13T11:54:00+05:30"));
  await page.route("**/environment/station?**", (r) =>
    r.fulfill({
      json: {
        observation: {
          station: "VOBG",
          distance_km: 20,
          temperature_c: 25,
          wind_kmh: 7.4,
          observed_at: "2026-12-13T06:00:00Z",
        },
      },
    }),
  );
  await page.route("**/city/tiles/places", (r) =>
    r.fulfill({ json: [{ name: "Kengeri", point: [77.4843, 12.923] }] }),
  );
  let offline = false;
  await page.route("**/environment/vulnerability", (r) => {
    const { latitude, longitude } = r.request().postDataJSON();
    if (latitude === 13.0111) return r.fulfill({ status: 503 });
    return r.fulfill({
      json: {
        source: "https://www.arcgis.com/",
        retrieved_at: "2026-12-12T19:30:00Z",
        sites:
          latitude === 12.923 && longitude === 77.4843
            ? [
                {
                  name: "Test crossing",
                  severity: "Moderate",
                  gap_m: 42,
                  radius: 100,
                },
              ]
            : [],
      },
    });
  });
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
  await page.route("https://api.open-meteo.com/**", (r) => r.abort());
  await page.goto("/workspace?view=environment");
  await startTestSession(page);
  const card = page.locator(".weather-now");
  const value = (k: string) => card.locator("[data-metric=" + k + "] strong");
  await expect(value("chance")).toHaveText("—");
  const layer = page.locator(".point-flood");
  await expect(layer).toContainText("No mapped zone covers this point");
  await expect(layer).toContainText("13 Dec 2026, 01:00 IST");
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
  })) {
    await expect(value(k)).toHaveText(text);
  }
  await expect(card.locator('[data-metric="amount"]')).toHaveCount(0);
  await expect(card).toContainText("wind 7.4 km/h");
  await expect(card).toContainText("Google may use a different source");
  await expect(layer).toContainText("Test crossing");
  await expect(layer).toContainText("42 m from centre");
  await expect(layer).toContainText("Current flooding is unverified");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  offline = true;
  await page.getByRole("button", { name: "Refresh weather" }).click();
  await expect(card.getByText(/Last successful lookup/)).toBeVisible();
  await expect(card.locator('[data-metric="amount"]')).toHaveCount(0);
  await expect(layer).toContainText("Test crossing");
  await find.fill("13.0111, 77.6123");
  await find.press("Enter");
  await expect(card.getByText(/No saved sample/)).toBeVisible();
  await expect(card.locator(".weather-metrics")).toHaveCount(0);
  await expect(layer).toContainText("Vulnerability is unknown");
  await expect(layer).not.toContainText("Test crossing");
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("a linked route point refreshes at expiry and distinguishes an older model hour", async ({
  page,
}) => {
  test.skip(process.env.URBANTWIN_SPATIAL_TESTS !== "1", "Requires demo login");
  await page.clock.install({ time: new Date("2026-12-14T01:29:00Z") });
  await page.route("**/environment/station?**", (r) =>
    r.fulfill({ json: { observation: null } }),
  );
  let requests = 0;
  await page.route("**/environment/current", (r) => {
    expect(r.request().postDataJSON()).toEqual({
      longitude: 77.4843,
      latitude: 12.923,
    });
    if (++requests > 1) return r.fulfill({ status: 503 });
    return r.fulfill({
      json: {
        provider: "Open-Meteo",
        temperature: 21,
        humidity: 64,
        chance: 0,
        amount: 0,
        speed: 0,
        time: "2026-12-14T01:00:00Z",
        checked_at: "2026-12-14T01:29:00Z",
        interval_seconds: 900,
      },
    });
  });
  await page.route("**/api/v1/environment", (r) =>
    r.fulfill({
      json: {
        now: "2026-12-14T01:30:00Z",
        sites: { Kengeri: [12.913, 77.484] },
        feeds: {
          weather: {
            id: 123,
            fetched_at: "2026-12-12T02:00:00Z",
            locations: {
              Kengeri: {
                grid: [12.91, 77.49],
                times: ["2026-12-13T23:00", "2026-12-14T02:00"],
                values: { temperature_2m: [18, 32], precipitation: [null, 10] },
              },
            },
          },
        },
      },
    }),
  );
  await page.goto("/workspace?view=environment#point=77.4843,12.923");
  await startTestSession(page);
  const card = page.locator(".weather-now");
  await expect(card).toContainText("Current conditions");
  await expect(card).toContainText("0 km/h");
  await page.evaluate(() =>
    localStorage.removeItem("urbantwin.weather.v3.12.923,77.4843"),
  );
  await page.clock.fastForward(61000);
  await expect(card).toContainText("Archived hourly model");
  await expect(card).toContainText("14 Dec 2026, 04:30 IST");
  await expect(card).toContainText("18 °C");
  await expect(card.locator('[data-metric="amount"]')).toHaveCount(0);
  await expect(
    card.getByRole("link", { name: "Original download" }),
  ).toHaveAttribute("href", "/api/v1/environment/downloads/123");
  await page.getByRole("button", { name: "Sign out" }).click();
});
