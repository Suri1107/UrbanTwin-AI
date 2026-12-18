import { expect, test } from "@playwright/test";
import { progress, remainingLine, type Point } from "../src/routeProgress";
import { startTestSession } from "./testSession";

const start: Point = [77.572, 12.975],
  corner: Point = [77.574, 12.975],
  end: Point = [77.574, 12.977];
const path = {
  points: [start, corner, end],
  steps: [
    { point: start, instruction: "Head east", metres: 217 },
    { point: corner, instruction: "Turn left toward north", metres: 222 },
  ],
  minutes: 6,
  metres: 439,
  gaps: [0, 0],
};

test("completed segments and partial streets disappear without repainting on jitter", () => {
  const half = progress([77.573, 12.97501], path);
  expect(remainingLine(path, half)).toEqual([[77.573, 12.975], corner, end]);
  const jitter = progress([77.57298, 12.975], path, half);
  expect(remainingLine(path, jitter)).toEqual(remainingLine(path, half));
  const turn = progress(corner, path, jitter);
  expect(turn.step).toBe(1);
  const second = progress([77.574, 12.976], path, turn);
  expect(remainingLine(path, second)).toEqual([[77.574, 12.976], end]);
  expect(remainingLine(path, progress(end, path, second))).toEqual([]);
  expect(path.points).toEqual([start, corner, end]);
});

test("Metro Guide follows GPS in both modes and clears tracking on stop", async ({
  page,
  context,
}) => {
  test.skip(process.env.URBANTWIN_GUIDE_TESTS !== "1");
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.grantPermissions(["geolocation"]);
  const move = (point: Point, accuracy = 5) =>
    context.setGeolocation({
      longitude: point[0],
      latitude: point[1],
      accuracy,
    });
  await move(start);
  await page.route("**/api/v1/users/station-route", (r) =>
    r.fulfill({ json: { walking: path, vehicle: { ...path, minutes: 2 } } }),
  );
  await page.goto("/workspace?view=metro-guide");
  await startTestSession(page);
  await page.locator(".guide-results button").first().click({ timeout: 15000 });
  const dot = page.locator(".guide-gps-dot");
  for (const mode of ["Walking", "Vehicle"]) {
    await move(start);
    await page
      .locator(".trip-options")
      .first()
      .getByRole("button", { name: new RegExp(mode) })
      .click();
    await page
      .getByRole("button", { name: "Start GPS · " + mode })
      .click({ timeout: 15000 });
    await expect(dot).toBeVisible();
    await expect(page.locator(".last-mile")).toContainText(/43[89] m left/);
    await move([77.573, 12.975]);
    await expect(page.locator(".last-mile")).toContainText(/33[01] m left/);
    await move(end, 100);
    await expect(page.locator(".last-mile")).toContainText("accuracy is low");
    await move([77.574, 12.976]);
    await expect(page.locator(".trip-step")).toContainText("Step 2");
    await expect(page.locator(".last-mile")).toContainText("111 m left");
    await move(end);
    await expect(page.locator(".last-mile")).toContainText("Near the end");
    await page.getByText("Stop GPS", { exact: true }).click();
    await expect(dot).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
