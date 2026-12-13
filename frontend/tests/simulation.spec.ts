import { expect, test } from "@playwright/test";

test("saved closure replays inaccessible trips, timeline and report", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires accounts and study network",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=simulations");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page
    .getByLabel("Affected corridor")
    .selectOption({ label: "Indiranagar → Whitefield" });
  await page.getByLabel("Study date").fill("2026-12-04");
  await page.getByRole("button", { name: "Run and save scenario" }).click();
  await expect(
    page.getByRole("row", { name: /Unreachable trips\/h/ }),
  ).toContainText("1,810");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Playback hour" })).toHaveValue(
    "0",
  );
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    page.getByRole("slider", { name: "Playback hour" }),
  ).not.toHaveValue("0");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const id = await page.getByLabel("Saved runs").inputValue();
  await page.reload();
  await page.getByLabel("Saved runs").selectOption(id);
  await expect(
    page.getByRole("link", { name: /Download scenario/ }),
  ).toHaveAttribute("href", "/api/v1/simulations/" + id);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("weather follows a locality and an arbitrary Bengaluru coordinate", async ({
  page,
}) => {
  test.skip(process.env.URBANTWIN_SPATIAL_TESTS !== "1", "Requires demo login");
  await page.clock.setFixedTime(new Date("2026-12-08T12:05:00+05:30"));
  await page.route("**/api/v1/city/tiles/places", (r) =>
    r.fulfill({ json: [{ name: "Marathahalli", point: [77.7, 12.96] }] }),
  );
  await page.route("**/api/v1/environment/current", (r) =>
    r.fulfill({
      json: {
        time: "2026-12-08T06:30:00Z",
        checked_at: "2026-12-08T06:35:00Z",
        provider: "Open-Meteo",
        temperature:
          r.request().postDataJSON().longitude === 77.7 ? 23.7 : 25.1,
        humidity: 56,
        speed: 8.3,
        chance: 15,
        amount: 0,
        interval_seconds: 900,
      },
    }),
  );
  await page.goto("/workspace?view=environment");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const box = page.getByLabel("Find a locality");
  await box.fill("Marathahalli");
  await page.getByRole("button", { name: /Marathahalli ·/ }).click();
  await expect(page.locator("[data-metric=temperature] strong")).toHaveText(
    "23.7 °C",
  );
  await box.fill("13.015, 77.713");
  await page.getByRole("button", { name: /Use 13.015/ }).click();
  await expect(page.locator("[data-metric=temperature] strong")).toHaveText(
    "25.1 °C",
  );
  await box.fill("10, 80");
  await expect(
    page.getByText("Enter a point inside the Bengaluru map."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
});
