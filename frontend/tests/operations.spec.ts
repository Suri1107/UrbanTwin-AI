import { expect, test } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the workspace",
  );
  await page.setViewportSize({ width: 375, height: 812 });
});
test("current traffic reports partial coverage and clears colours when the feed expires", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/city/tiles/source", (r) => r.fulfill({ status: 503 }));
  let requests = 0;
  await page.route("**/traffic/route", (route) => {
    const { start, end, hour } = route.request().postDataJSON();
    expect(hour).toBeNull();
    const online = ++requests <= 2;
    // The first alternative has better percentage coverage, but its gaps
    // could still conceal more than the entire observed heavy distance.
    const gap = requests === 1 ? 6500 : 50;
    const mid = [77.56, 12.93];
    return route.fulfill({
      json: {
        live: false,
        hour: 20,
        snap: [0, 0],
        bus_feed: {
          updated: online ? "2026-12-13T15:18:26Z" : null,
          checked: "2026-12-13T15:37:26Z",
          window_minutes: 60,
        },
        routes: [
          {
            name: "Shortest",
            minutes: 20,
            km: 10,
            delay: 7,
            covered_m: online ? 4000 : 0,
            parts: online
              ? [
                  {
                    level: "Heavy",
                    metres: 4000,
                    points: [start, mid],
                    buses: 7,
                    bus_kmh: 10,
                    baseline_kmh: 22,
                    from_stop: "West",
                    to_stop: "Central",
                  },
                  { level: "Route", metres: 6000, points: [mid, end] },
                ]
              : [{ level: "Route", metres: 10000, points: [start, end] }],
          },
          {
            name: "Alternative 1",
            minutes: 25,
            km: 12,
            delay: 6,
            covered_m: online ? 12000 - gap : 0,
            parts: online
              ? [
                  { level: "Light", metres: 12000 - gap, points: [start, mid] },
                  { level: "Route", metres: gap, points: [mid, end] },
                ]
              : [{ level: "Route", metres: 12000, points: [start, end] }],
          },
        ],
      },
    });
  });
  await page.goto("/workspace?view=traffic");
  await page.getByRole("button", { name: "Try a demo" }).click();
  for (const [label, name] of [
    ["Starting point", "Kengeri"],
    ["Destination", "Jayanagar"],
  ]) {
    const f = page.getByLabel(label, { exact: true });
    await f.fill(name);
    await f.press("Enter");
  }
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.locator(".flow-panel")).toContainText(
    "40% of route observed",
  );
  await expect(page.getByText(/less heavy bus slowdown/)).toHaveCount(0);
  await expect(page.getByText(/grey sections could hide/)).toBeVisible();
  await expect(page.getByText(/Observed bus speeds/)).toContainText(
    "20:48 IST",
  );
  await expect(page.locator(".trip-checked")).toContainText("21:07 IST");
  const alternative = page.locator(".trip-options button").nth(1);
  await expect(alternative).toContainText("46% observed");
  await expect(alternative).toContainText("6.50 km unreported");
  await expect(alternative.locator(".trip-preview span").first()).toHaveCSS(
    "background-color",
    "rgb(64, 231, 140)",
  );
  await expect(page.locator(".flow-track button").nth(1)).toHaveCSS(
    "background-color",
    "rgb(168, 179, 190)",
  );
  await page.locator(".flow-list button").first().click();
  await expect(page.locator(".flow-focus")).toContainText("7 buses");
  await page.clock.fastForward(61000);
  await expect(alternative).toContainText(">99% observed");
  await expect(page.getByText(/grey sections could hide/)).toHaveCount(0);
  await expect(alternative).toContainText("50 m unreported");
  await page
    .getByRole("button", { name: /at least 3.95 km less heavy bus slowdown/ })
    .click();
  await expect(alternative).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".flow-panel")).toContainText("Alternative 1");
  await page.clock.fastForward(61000);
  await expect(alternative).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Current bus speeds unavailable")).toBeVisible();
  await expect(page.locator(".flow-focus")).toHaveCount(0);
  await expect(page.locator(".flow-track button")).toHaveCount(1);
  await expect(page.locator(".flow-panel")).toContainText(
    "No matching bus observations",
  );
  await expect(page.locator(".flow-track button")).toHaveCSS(
    "background-color",
    "rgb(168, 179, 190)",
  );
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("compare a heavy trip, switch to the quicker path and reset on edit", async ({
  page,
}) => {
  const studyRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/traffic\/(network|history)/.test(request.url()))
      studyRequests.push(request.url());
  });
  await page.route("**/city/tiles/source", (route) =>
    route.fulfill({ status: 503 }),
  );
  await page.route("**/traffic/route", (route) => {
    expect(route.request().headers()["x-urbantwin-request"]).toBe("workspace");
    const { start, end, hour } = route.request().postDataJSON();
    expect(hour).toBe(18);
    expect(start).toEqual([77.5919, 13.0382]);
    expect(end).toEqual([77.6123, 12.9432]);
    const points = [start, end];
    return route.fulfill({
      json: {
        live: false,
        hour,
        snap: [20, 30],
        weather_downloaded_at: "2026-12-12T01:00:00Z",
        flood_retrieved_at: "2026-12-11T02:00:00Z",
        routes: [
          {
            name: "Shortest",
            minutes: 62,
            weather_points: [start, [77.6, 13], end],
            weather: [
              null,
              {
                site: "Saved grid",
                gap_km: 1.3,
                temp: 19,
                rain: 0,
                download: 10,
                time: "2026-12-12T13:00:00Z",
              },
              null,
            ],
            km: 27,
            delay: 27,
            level: "Heavy",
            flood_sites: [
              {
                name: "Study location",
                point: start,
                at_km: 1,
                radius: 100,
                gap_m: 40,
                severity: "Moderate",
              },
            ],
            parts: [
              {
                level: "Heavy",
                points,
                metres: 27000,
                speed: 26,
                delay_s: 1620,
              },
            ],
          },
          {
            name: "Alternative 1",
            minutes: 52,
            km: 31,
            delay: 9,
            level: "Light",
            flood_sites: [],
            parts: [{ level: "Light", points, metres: 31000 }],
          },
        ],
      },
    });
  });
  await page.goto("/workspace?view=traffic#from=77.4843,12.923");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(page.getByLabel("Starting point", { exact: true })).toHaveValue(
    "Kengeri",
  );
  await page.getByRole("button", { name: "New trip" }).click();
  for (const [label, name] of [
    ["Starting point", "Hebbal"],
    ["Destination", "12.9432, 77.6123"],
  ]) {
    const input = page.getByLabel(label, { exact: true });
    await input.fill(name);
    await input.press("Enter");
  }
  await page.getByLabel("Departure").selectOption("18");
  await page.getByRole("button", { name: "Find routes" }).click();
  await expect(page.getByText(/Simulation · 18:00 IST/)).toBeVisible();
  expect(studyRequests).toEqual([]);
  await expect(page.getByText("Study location")).toBeVisible();
  await expect(page.getByText("27.00 km of heavy traffic")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /less heavy traffic/ }),
  ).toBeVisible();
  await expect(page.locator(".flow-track button")).toHaveCSS(
    "background-color",
    "rgb(255, 48, 73)",
  );
  await expect(page.locator(".flow-track button")).toHaveCSS(
    "cursor",
    /aurora.*4 3, pointer/,
  );
  await page.locator(".flow-list button").first().click();
  await expect(page.locator(".flow-focus")).toContainText("26 km/h");
  const exposure = page.locator(".trip-exposure");
  await expect(exposure).toContainText("Downloaded 11 Dec 2026, 07:30 IST");
  await expect(exposure).toContainText("Downloaded 12 Dec 2026, 06:30 IST");
  await expect(exposure).toContainText("12 Dec 2026, 18:30 IST");
  await expect(exposure).toContainText("0 mm rain");
  await expect(exposure.getByText("No matching saved sample")).toHaveCount(2);
  await expect(
    exposure.getByRole("link", { name: "Check current weather" }).nth(1),
  ).toHaveAttribute("href", "/workspace?view=environment#point=77.6,13");
  await expect(
    page.getByRole("button", { name: /fewest mapped/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /save 10 min/ }).click();
  await expect(page.getByText(/No mapped buffers/)).toBeVisible();
  await expect(page.locator(".flow-focus")).toHaveCount(0);
  await expect(
    page.getByText("No heavy traffic in this simulation"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Alternative 1/ }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByLabel("Starting point", { exact: true }).fill("New place");
  await expect(page.locator(".trip-options")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Find routes" }),
  ).toBeDisabled();
});
test("monitor and return to a saved study with all three formats", async ({
  page,
}) => {
  await page.goto("/workspace?view=pipeline");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(page.locator(".monitor-flow")).toContainText(
    "original downloads",
  );
  await page.goto("/workspace?view=reports");
  await page.getByText("Generate report").click();
  await expect(page.locator("article.report-actions")).toHaveCount(1);
  await page.reload();
  for (const name of ["PDF", "CSV", "JSON"]) {
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name, exact: true }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(
      new RegExp("[.]" + name.toLowerCase() + "$"),
    );
    expect(await file.failure()).toBeNull();
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});
