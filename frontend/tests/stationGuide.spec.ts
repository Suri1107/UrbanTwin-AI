import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { type Network } from "../src/metro";
import {
  distance,
  nearby,
  pinOffsets,
  findPlaces,
  nearestStop,
  type Venue,
  type Station,
} from "../src/stationPlaces";

const stations: Station[] = [
  { id: "a", name: "A", point: [77.5, 13], lines: ["purple"] },
  { id: "b", name: "B", point: [77.55, 13], lines: ["purple"] },
];
test("five co-located pins stay separate from each other and the station", () => {
  const stop = { x: 150, y: 200 };
  const pins = pinOffsets(stop, Array(5).fill(stop), 300, 400);
  const occupied = [{ dx: 0, dy: 0 }];
  for (const pin of pins) {
    expect(
      occupied.every(
        (p) => Math.abs(p.dx - pin.dx) >= 50 || Math.abs(p.dy - pin.dy) >= 41,
      ),
    ).toBeTruthy();
    occupied.push(pin);
  }
});
test("local archive covers the full network and the map pins follow the chosen stop", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_GUIDE_TESTS !== "1",
    "Requires an indexed local city map and Metro feed",
  );
  const dir = "../data/city-map/";
  const { revision } = JSON.parse(readFileSync(dir + "active.json", "utf8"));
  const network: Network = JSON.parse(
    readFileSync(dir + "metro/network.json", "utf8"),
  );
  const venues: Venue[] = JSON.parse(
    readFileSync(dir + revision + ".venues.json", "utf8"),
  ).entries;
  for (const station of network.stations) {
    const results = nearby(venues, station, "all");
    expect(results, station.name).toHaveLength(5);
    expect(new Set(results.map((r) => r.place.kind)).size).toBe(5);
    expect(
      results.every((r, i) => !i || r.metres >= results[i - 1].metres),
    ).toBeTruthy();
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 930 });
  await page.goto("/workspace?view=metro-guide");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Metro Guide", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("From station")).toHaveCount(0);
  await expect(
    page.locator(
      ".metro-playback,.metro-fields,.metro-fare,.metro-directions,.metro-trip",
    ),
  ).toHaveCount(0);
  const station = page.getByLabel("Explore a station");
  await expect(station).toHaveValue("majestic", { timeout: 15000 });
  await expect(station.locator("option")).toHaveCount(
    network.stations.length + 1,
  );
  await expect(page.locator(".guide-lines button")).toHaveCount(2);
  await page.getByRole("button", { name: "Green Line", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Green Line", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.locator(".guide-rail button").last().click();
  await expect(station).not.toHaveValue("majestic");
  await page.getByRole("button", { name: "Full network" }).click();
  await expect(station).toHaveValue("");
  await expect(page.locator(".guide-list")).toHaveCount(0);
  await expect(page.locator(".station-pin")).toHaveCount(0);
  await station.selectOption({ label: "Kengeri" }, { timeout: 20000 });
  await expect(page.locator(".guide-results button")).toHaveCount(5);
  await expect(page.locator(".station-pin button")).toHaveCount(5, {
    timeout: 15000,
  });
  await expect(page.locator(".guide-results .guide-badge")).toHaveCount(5);
  const logos = page.locator(".guide-filters img");
  if (await logos.count()) {
    await expect(logos).toHaveCount(4);
    await expect
      .poll(() =>
        logos.evaluateAll((els) =>
          els.every((el) => (el as HTMLImageElement).naturalWidth > 0),
        ),
      )
      .toBe(true);
  }
  await expect(page.locator(".guide-list")).toContainText(
    "Kengeri Police Station",
  );
  await page
    .getByRole("button", { name: "Police stations", exact: true })
    .click();
  await page.locator(".station-pin button").first().click({ timeout: 10000 });
  await expect(page.locator(".guide-choice")).toContainText("Closest stop");
  await page.getByRole("searchbox").fill("Lalbagh Botanical");
  await page.locator(".guide-matches button").first().click();
  await expect(page.locator(".guide-choice")).toContainText(
    "Lalbagh Botanical",
  );
  await expect(
    page.locator('.station-pin button[aria-pressed="true"] .pin-caption'),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".guide-choice")).toBeVisible();
  await expect(page.locator(".station-guide")).toBeVisible();
  await expect(page.locator(".guide-picker")).toBeVisible();
  expect(
    await page.locator(".guide-picker").evaluate((el) => el.clientHeight),
  ).toBeLessThan(50);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.locator(".guide-results button")).toHaveCount(5);
  expect(errors).toEqual([]);
});
const places: Venue[] = [
  { kind: "hotel", name: "Far hotel", point: [77.51, 13] },
  { kind: "hotel", name: "Near hotel", point: [77.501, 13] },
  { kind: "police", name: "B Police Station", point: [77.551, 13] },
  { kind: "hospital", name: "Distant Hospital", point: [77.7, 13] },
];
test("rank by metres, retain nearest per category and match a place to another stop", () => {
  expect(distance(stations[0].point, places[1].point)).toBeCloseTo(108.35, 0);
  expect(nearby(places, stations[0], "all").map((r) => r.place.name)).toEqual([
    "Near hotel",
    "B Police Station",
  ]);
  expect(nearby(places, stations[0], "hospital")).toHaveLength(0);
  expect(nearby(places, stations[0], "hotel").map((r) => r.place.name)).toEqual(
    ["Near hotel", "Far hotel"],
  );
  expect(nearestStop(stations, places[2]).id).toBe("b");
  expect(findPlaces(places, "B POLICE")[0]).toBe(places[2]);
});

test("search across the network, choose a destination and recover from missing places without the basemap", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded workspace",
  );
  await page.route("**/api/v1/city/tiles/source", (r) =>
    r.fulfill({ status: 503 }),
  );
  await page.route("**/api/v1/city/metro", (r) =>
    r.fulfill({
      json: {
        network: {
          stations,
          lines: [
            {
              id: "purple",
              name: "Purple",
              stops: ["a", "b"],
              points: stations.map((s) => s.point),
              indices: [0, 1],
            },
          ],
          checked_at: "2026-12-14T04:00:00Z",
          version: "sample",
        },
      },
    }),
  );
  let failed = false;
  await page.route("**/api/v1/city/tiles/venues", (r) => {
    if (!failed) {
      failed = true;
      return r.fulfill({ status: 404 });
    }
    return r.fulfill({
      json: { revision: "20261122_124456_pt", entries: places },
    });
  });
  await page.goto("/workspace?view=metro-guide");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page.getByRole("button", { name: "Retry places" }).click();

  await expect(page.getByLabel("Explore a station")).toHaveValue("a");
  await page.getByRole("button", { name: "Hospitals", exact: true }).click();
  await expect(
    page.getByText("No matching places mapped within 8 km."),
  ).toBeVisible();
  await page.getByRole("searchbox").fill("b police");
  await page
    .getByRole("button", { name: /B Police Station.*Closest stop/ })
    .click();
  await expect(page.getByLabel("Explore a station")).toHaveValue("b");
  await expect(page.getByRole("link", { name: "Walk from B" })).toHaveAttribute(
    "href",
    /origin=13,77.55&destination=13,77.551/,
  );
  await page.getByRole("link", { name: "Plan trip in Namma Metro" }).click();
  await expect(
    page.getByRole("heading", { name: "Namma Metro", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "To station" })).toHaveValue(
    "b",
  );
  await expect(
    page.locator(".station-guide,.guide-list,.station-pin"),
  ).toHaveCount(0);
  await page.getByRole("combobox", { name: "From station" }).selectOption("a");
  await expect(
    page.getByText("1 stop · Direct", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear trip" }).click();
  await expect(page.getByRole("combobox", { name: "To station" })).toHaveValue(
    "",
  );
});
