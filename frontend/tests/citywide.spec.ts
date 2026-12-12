import { expect, test } from "@playwright/test";

test("citywide coverage opens first and weather follows the chosen neighbourhood", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires demo accounts",
  );
  await page.clock.setFixedTime(new Date("2026-12-07T10:35:00+05:30"));
  await page.route("https://api.open-meteo.com/v1/forecast?**", (route) =>
    route.fulfill({
      json: {
        latitude: 12.97,
        longitude: 77.75,
        current_units: { temperature_2m: "°C" },
        current: { time: "2026-12-07T10:30", temperature_2m: 24 },
      },
    }),
  );
  await page.goto("/workspace?view=map");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByRole("combobox", { name: "Map coverage" }),
  ).toHaveValue("city");
  const city = page.getByRole("region", { name: "Citywide Bengaluru map" });
  await city.getByRole("combobox").selectOption("Whitefield");
  const request = page.waitForRequest((r) =>
    r.url().startsWith("https://api.open-meteo.com/v1/forecast?"),
  );
  await city.getByRole("button", { name: "Weather · Whitefield" }).click();
  const url = new URL((await request).url());
  expect(url.searchParams.get("longitude")).toBe("77.749");
  await expect(city.getByText(/24 °C · 2026-12-07 10:30 IST/)).toBeVisible();
  await city.getByRole("button", { name: "Fit entire city" }).click();
  await expect(
    city.getByRole("button", { name: "Weather · City centre" }),
  ).toBeVisible();
  await expect(city.getByText(/24 °C/)).toHaveCount(0);
  await page.route("https://api.open-meteo.com/v1/forecast?**", (route) =>
    route.abort("internetdisconnected"),
  );
  await city.getByRole("button", { name: "Weather · City centre" }).click();
  await expect(
    city.getByText(/IST · cached modelled temperature/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
});
