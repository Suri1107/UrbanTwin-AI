import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";

test("citywide coverage opens first and weather follows the chosen neighbourhood", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires demo accounts",
  );
  await page.clock.setFixedTime(new Date("2026-12-07T10:35:00+05:30"));
  await page.route("**/api/v1/environment/current", (route) =>
    route.fulfill({
      json: {
        time: "2026-12-07T05:00:00Z",
        checked_at: "2026-12-07T05:05:00Z",
        temperature: 24,
        humidity: 54,
        speed: 8,
        chance: 15,
        amount: 0,
        provider: "Open-Meteo",
      },
    }),
  );
  await page.goto("/workspace?view=map");
  await startTestSession(page);
  await expect(
    page.getByRole("combobox", { name: "Map coverage" }),
  ).toHaveValue("city");
  const city = page.getByRole("region", { name: "Citywide Bengaluru map" });
  await city
    .getByRole("combobox", { name: "Go to neighbourhood" })
    .selectOption("Whitefield");
  const request = page.waitForRequest((r) =>
    r.url().endsWith("/api/v1/environment/current"),
  );
  await city.getByRole("button", { name: "Weather · Whitefield" }).click();
  expect((await request).postDataJSON()).toEqual({
    latitude: 12.9696,
    longitude: 77.7497,
  });
  await expect(city.locator("[data-metric=temperature] strong")).toHaveText(
    "24 °C",
  );
  await expect(city.locator(".weather-stamp")).toContainText(
    "7 Dec 2026, 10:30 IST",
  );
  await city.getByRole("button", { name: "Fit entire city" }).click();
  await expect(
    city.getByRole("button", { name: "Weather · City centre" }),
  ).toBeVisible();
  await expect(city.getByText(/24 °C/)).toHaveCount(0);
  await page.route("**/api/v1/environment/current", (route) =>
    route.abort("internetdisconnected"),
  );
  await city.getByRole("button", { name: "Weather · City centre" }).click();
  await expect(
    city.getByText(/Current update unavailable. Archive/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
});
