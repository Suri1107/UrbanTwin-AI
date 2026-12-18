import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";
import {
  itinerary,
  features,
  track,
  journeyTime,
  measure,
  position,
  journeyFare,
  durationLabel,
  type Network,
} from "../src/metro";

const network: Network = {
  source: "fixture",
  version: "sample",
  checked_at: "2026-12-14T04:00:00Z",
  valid_until: "2027-12-31",
  fare_paise: [
    [null, 1000, 3000, 2000],
    [1000, null, 1000, 1000],
    [2500, 1000, null, 3000],
    [2000, 1000, 3000, null],
  ],
  transfers: [
    { station: "b", from: "purple", to: "green", seconds: 180 },
    { station: "b", from: "green", to: "purple", seconds: 240 },
  ],
  stations: [
    { id: "a", name: "West", point: [77.5, 13], lines: ["purple"] },
    {
      id: "b",
      name: "Transfer",
      point: [77.55, 13],
      lines: ["purple", "green"],
    },
    { id: "c", name: "South", point: [77.55, 12.93], lines: ["green"] },
    { id: "d", name: "East", point: [77.6, 13], lines: ["purple"] },
  ],
  lines: [
    {
      id: "purple",
      name: "Purple Line",
      forward: {
        arrival: [0, 120, 360],
        departure: [0, 180, 360],
        interval: 480,
      },
      reverse: {
        arrival: [0, 180, 420],
        departure: [0, 240, 420],
        interval: 600,
      },
      color: "#880088",
      stops: ["a", "b", "d"],
      indices: [0, 2, 3],
      points: [
        [77.5, 13],
        [77.52, 13.01],
        [77.55, 13],
        [77.6, 13],
      ],
    },
    {
      id: "green",
      name: "Green Line",
      forward: { arrival: [0, 300], departure: [0, 300], interval: 480 },
      reverse: { arrival: [0, 240], departure: [0, 240], interval: 600 },
      color: "#008800",
      stops: ["b", "c"],
      indices: [0, 1],
      points: [
        [77.55, 13],
        [77.55, 12.93],
      ],
    },
  ],
};

test("Metro legs follow the track in travel order and exclude unused stops", () => {
  const legs = itinerary(network, "c", "a");
  expect(legs.map((l) => l.line.id)).toEqual(["green", "purple"]);
  expect(track(legs[1])).toEqual([
    [77.55, 13],
    [77.52, 13.01],
    [77.5, 13],
  ]);
  expect(
    features(network, "", legs, "c", "a")
      .features.filter((f) => f.geometry.type === "Point")
      .map((f) => f.properties?.station),
  ).toEqual(["a", "b", "c"]);
  expect(itinerary(network, "a", "d")).toMatchObject([{ from: 0, to: 2 }]);
  expect(itinerary(network, "c", "unknown")).toEqual([]);
  expect(itinerary(network, "b", "b")).toEqual([]);
});

test("Metro time includes intermediate dwell and uses directional transfers only after boarding", () => {
  const time = (a: string, b: string) =>
    journeyTime(network, itinerary(network, a, b));
  expect(time("a", "d")?.total).toBe(360);
  expect(time("b", "d")?.total).toBe(180);
  expect(time("a", "c")).toMatchObject({
    rides: [120, 300],
    riding: 420,
    walking: 180,
    waiting: 240,
    total: 840,
  });
  expect(time("c", "a")?.total).toBe(960);
  expect(
    journeyTime({ ...network, transfers: [] }, itinerary(network, "c", "a")),
  ).toBeNull();
  expect(time("b", "b")).toBeNull();
  expect(durationLabel(3600)).toBe("1 hr");
  expect(durationLabel(3900)).toBe("1 hr 5 min");
});

test("Train follows bends in both directions and stops for changes and dwell", () => {
  const trip = (a: string, b: string) =>
    journeyTime(network, itinerary(network, a, b))!.phases.map(measure);
  const phases = trip("a", "c");
  expect(phases.map((s) => [s.kind, s.start, s.end])).toEqual([
    ["ride", 0, 120],
    ["walk", 120, 300],
    ["wait", 300, 540],
    ["ride", 540, 840],
  ]);
  expect(position(phases[0], 60)[1]).toBeGreaterThan(13);
  expect(position(phases[1], 150)).toEqual([77.55, 13]);
  expect(position(phases[2], 400)).toEqual([77.55, 13]);
  expect(position(phases[3], 840)).toEqual([77.55, 12.93]);
  const reverse = trip("d", "a");
  expect(reverse.map((s) => s.kind)).toEqual(["ride", "stop", "ride"]);
  expect(position(reverse[2], 240)).toEqual([77.55, 13]);
  expect(position(reverse[2], 420)).toEqual([77.5, 13]);
});

test("Metro fares use the whole station pair and handle older caches", () => {
  expect(journeyFare(network, "a", "c")).toBe("₹30");
  expect(journeyFare(network, "c", "a")).toBe("₹25");
  expect(journeyFare(network, "a", "a")).toBeNull();
  expect(journeyFare(network, "a", "unknown")).toBeNull();
  expect(
    journeyFare({ ...network, fare_paise: undefined }, "a", "c"),
  ).toBeNull();
});

test("Metro filters and trip planning work with cached stations and no map tiles", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded workspace",
  );
  await page.route("**/api/v1/city/tiles/source", (route) =>
    route.fulfill({ status: 503 }),
  );
  let requests = 0;
  await page.route("**/api/v1/city/metro", (route) =>
    route.fulfill({
      json:
        ++requests === 1
          ? { network: null, updating: true, stale: true }
          : { network, updating: false, stale: true },
    }),
  );
  await page.goto("/workspace?view=map");
  await startTestSession(page);
  const panel = page.getByRole("region", { name: "Namma Metro" });
  await expect(
    page.getByRole("region", { name: "Citywide Bengaluru map" }),
  ).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.getByRole("link", { name: "Namma Metro", exact: true }).click();
  await expect(page).toHaveURL(/view=metro/);
  await expect(
    page.getByRole("heading", { name: "Namma Metro", level: 1 }),
  ).toBeVisible();
  const button = (name: string) =>
    panel.getByRole("button", { name, exact: true });
  // The first response intentionally queues a background refresh and a second poll.
  await expect(panel).toContainText("Saved map", { timeout: 15000 });
  await expect(
    page.locator(".station-guide,.guide-list,.station-pin"),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((r) => r.name.endsWith("/city/tiles/venues")),
    ),
  ).toBeFalsy();
  await button("Purple").click();
  await expect(panel).toContainText("West ↔ East · 3 stations");
  const from = panel.getByRole("combobox", { name: "From station" });
  const to = panel.getByRole("combobox", { name: "To station" });
  await from.selectOption("a");
  await to.selectOption("c");
  await expect(panel).toContainText("2 stops · 1 change");
  await expect(panel).toContainText("About 14 min");
  const fare = panel.locator(".metro-fare");
  await expect(fare).toHaveText("₹30 Standard one-way fare");
  await expect(panel).toContainText("4 min estimated connection wait");
  const table = panel.getByRole("table", {
    name: "Metro stations and train changes",
  });
  const rows = table.locator("tbody tr");
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByRole("rowheader")).toContainText(
    "Purple Line",
  );
  await expect(rows.first().getByRole("cell")).toHaveText([
    "West",
    "Transfer",
    "Change to Green Line",
    "2 min",
  ]);
  await expect(rows.last().getByRole("cell")).toHaveText([
    "Transfer",
    "South",
    "Exit at destination",
    "5 min",
  ]);
  await button("Start simulation").click();
  await button("Pause").click();
  await button("Reset simulation").click();
  await button("Next station").click();
  await expect(panel).toContainText("Change platforms at Transfer");
  await button("Next station").click();
  await expect(panel).toContainText("Arrived at South");
  await button("Reverse Metro trip").click();
  await expect(button("Start simulation")).toBeVisible();
  await expect(rows.first().getByRole("rowheader")).toContainText("Green Line");
  await expect(rows.first().getByRole("cell")).toHaveText([
    "South",
    "Transfer",
    "Change to Purple Line",
    "4 min",
  ]);
  await expect(panel).toContainText("About 16 min");
  await expect(fare).toContainText("₹25");
  await from.selectOption("d");
  await expect(panel).toContainText("Direct");
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByRole("cell")).toHaveText([
    "East",
    "West",
    "Exit at destination",
    "7 min",
  ]);
  await expect(panel).toContainText("About 7 min");
  await expect(fare).toContainText("₹20");
  await to.selectOption("");
  await expect(panel.locator(".metro-duration")).toHaveCount(0);
  await expect(fare).toHaveCount(0);
  await expect(table).toHaveCount(0);
  await expect(button("Start simulation")).toHaveCount(0);
  await from.selectOption("a");
  await to.selectOption("b");
  await expect(panel).toContainText("About 2 min");
  await expect(fare).toContainText("₹10");
  await button("Clear trip").click();
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await page
    .getByRole("link", { name: "Traffic intelligence", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Traffic intelligence", level: 1 }),
  ).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
});
