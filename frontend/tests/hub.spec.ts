import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const station = (id: string, x: number) => ({
  id,
  name: id,
  point: [x, 12.96],
  lines: ["green"],
});
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await page.route("**/api/v1/**", (r) => {
    const path = new URL(r.request().url()).pathname.slice(8);
    const data: Record<string, unknown> = {
      "users/me": {
        display_name: "Test",
        settings: { metric: "temperature", days: 7 },
        admin: true,
        demo: false,
      },
      "users/travel": {
        language: "en",
        saved: [{ start: "First", end: "Second" }],
      },
      "users/contact": { suffix: "" },
      "city/metro": {
        network: {
          stations: [station("First", 77.5), station("Second", 77.6)],
          lines: [
            {
              name: "Green",
              id: "green",
              stops: ["First", "Second"],
              points: [
                [77.5, 12.96],
                [77.6, 12.96],
              ],
              color: "#080",
            },
          ],
          checked_at: new Date().toISOString(),
          valid_until: "2027-01-01",
        },
      },
      "city/tiles/venues": {
        entries: [
          { kind: "hospital", name: "City hospital", point: [77.5, 12.96] },
        ],
      },
      "users/notices": ["green", "purple"].map((line) => ({
        line,
        message: line + " delay",
        expires: new Date(Date.now() + 100000).toISOString(),
      })),
      "traffic/route": {
        live: false,
        routes: [{ parts: [{ level: "Heavy", metres: 800 }], covered_m: 900 }],
      },
      "environment/current": {
        amount: 0,
        chance: 76,
        provider: "Test",
        time: new Date().toISOString(),
      },
      "admin/hub": {
        reports: [
          {
            day: "2026-12-18",
            visits: 3,
            runs: 1,
            rejected: 2,
            rows_read: 100,
            bytes: 1048576,
            generated: new Date().toISOString(),
          },
        ],
        usage: [],
        stages: [1, 24, 1],
        sizes: [{ name: "bronze", bytes: 4096, rows: 1 }],
        paths: [{ prior: "map", tab: "metro", total: 5 }],
      },
      "pipelines/runs": [
        {
          id: 1,
          status: "succeeded",
          started_at: new Date().toISOString(),
          records_read: 100,
          rejected: 2,
        },
      ],
      "pipelines/summaries": [
        {
          day: "2026-12-18",
          zone_id: "east",
          zone_name: "East",
          source_id: "test",
          metric: "temperature",
          unit: "C",
          mean_value: 25,
          hours: 1,
        },
      ],
      "pipelines/lineage": [
        {
          observed_at: new Date().toISOString(),
          value: 25,
          run_id: 1,
          download_id: 2,
          raw_index: 0,
        },
      ],
      sensors: {
        tick: 4,
        simulated_at: new Date().toISOString(),
        devices: [
          {
            id: "virtual-temp",
            kind: "Temperature",
            label: "West",
            status: "Healthy",
            reading: 26,
            interval: 120,
            unit: "C",
          },
        ],
      },
    };
    return r.fulfill({ json: data[path] ?? {} });
  });
});
test("alerts use matching lines and stop on request", async ({ page }) => {
  await page.goto("/workspace?view=alerts&from=First&to=Second");
  await page.getByText("Start checks", { exact: true }).click();
  await expect(page.locator(".hub")).toContainText("green delay");
  await expect(page.locator(".hub")).not.toContainText("purple delay");
  await expect(page.locator(".hub")).toContainText("76% rain chance");
  await expect(page.locator(".hub")).toContainText("800 m");
  await page.getByText("Stop checks", { exact: true }).click();
  await expect(page.locator(".hub")).not.toContainText("green delay");
});
test("downloaded rail guide works offline", async ({ page, context }) => {
  await page.goto("/workspace?view=offline");
  const file = page.waitForEvent("download");
  await page.getByText("Download offline guide", { exact: true }).click();
  const html = await readFile(await (await file).path(), "utf8");
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.setContent(html);
  await expect(offline.locator("svg circle")).toHaveCount(2);
  await expect(offline.locator("#station-0")).toContainText("City hospital");
  await expect(offline.locator("script")).toHaveCount(0);
});
test("owner data tools show connected aggregates", async ({ page }) => {
  await page.goto("/admin?view=hub");
  const hub = page.locator(".hub");
  await expect(hub).toContainText("98%");
  for (const [label, expected] of [
    ["Data lineage", "Recalculated mean"],
    ["API quotas", "WeatherAPI"],
    ["Warehouse analytics", "bronze"],
    ["Sensor twin", "DS18B20"],
    ["User journeys", "Namma Metro"],
    ["Automated reports", "Download CSV"],
    ["Metro notices", "Publish notice"],
  ]) {
    await hub.getByRole("button", { name: label, exact: true }).click();
    await expect(hub).toContainText(expected);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  }
});
test("owner inspects drift and queues a single replay", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/admin/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/admin/")[1];
    if (path === "recovery/12/replay") {
      calls++;
      expect(r.request().method()).toBe("POST");
      return r.fulfill({ json: { queued: 12 }, status: 202 });
    }
    const run = {
      id: 12,
      source_id: "cams-air",
      requested_day: "2026-12-12",
      status: "failed",
      changes: 1,
    };
    if (path === "reconcile") return r.fulfill({ json: [run] });
    if (path === "recovery")
      return r.fulfill({
        json: [
          {
            ...run,
            run_id: 12,
            state: calls ? "queued" : "open",
            attempts: 0,
            download_id: 9,
            changed: new Date().toISOString(),
          },
        ],
      });
    return r.fulfill({
      json: {
        run: 12,
        day: run.requested_day,
        bronze: 24,
        read: 24,
        written: 23,
        duplicates: 0,
        rejected: 1,
        stored: 23,
        hours: 23,
        missing: [7],
        mismatches: [],
        gold: { hours: 23, mean: 14 },
        mean: 14,
        drift: ["Added hourly.dust"],
        issues: ["Incomplete UTC day"],
      },
    });
  });
  await page.goto("/admin?view=hub#recovery");
  const panel = page.locator(".hub");
  await expect(panel).toContainText("Added hourly.dust");
  await expect(panel).toContainText("07:00");
  await panel.getByRole("button", { name: "Replay original" }).click();
  await expect(panel.locator(".recovery-job strong")).toHaveText("queued");
  await expect(panel.getByText("Replay original")).toHaveCount(0);
  expect(calls).toBe(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
