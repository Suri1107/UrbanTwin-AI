import { expect, test } from "@playwright/test";
import { itinerary, features, track, type Network } from "../src/metro";

const network: Network = {
  source: "fixture",
  version: "sample",
  checked_at: "2026-12-14T04:00:00Z",
  valid_until: "2027-12-31",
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
  await page.getByRole("button", { name: "Try a demo" }).click();
  const panel = page.getByRole("region", { name: "Namma Metro" });
  const button = (name: string) =>
    panel.getByRole("button", { name, exact: true });
  await expect(panel).toContainText("Saved map");
  await button("Purple").click();
  await expect(panel).toContainText("West ↔ East · 3 stations");
  await button("Plan Metro trip").click();
  const from = panel.getByRole("combobox", { name: "From station" });
  const to = panel.getByRole("combobox", { name: "To station" });
  await from.selectOption("a");
  await to.selectOption("c");
  await expect(panel).toContainText("2 stops · 1 change");
  await expect(panel).toContainText("Change at Transfer");
  await button("Reverse Metro trip").click();
  await expect(panel).toContainText("Board at South");
  await from.selectOption("d");
  await expect(panel).toContainText("Direct");
  await panel.getByRole("checkbox").uncheck();
  await expect(from).toHaveCount(0);
  await page
    .getByRole("link", { name: "Traffic intelligence", exact: true })
    .click();
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await panel.getByRole("checkbox").check();
  await expect(button("Plan Metro trip")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
});
