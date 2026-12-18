import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";
test("explore a dated traffic bottleneck, change corridor and inspect the hourly evidence", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the traffic scenario",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=traffic");
  await startTestSession(page);
  await expect(
    page.getByRole("heading", { name: "Traffic intelligence" }),
  ).toBeVisible();
  await page.getByText("Explore the synthetic corridor study").click();
  await page.getByLabel("Study day (IST)").fill("2026-12-04");
  const slider = page.getByRole("slider", { name: /Map hour/ });
  await expect(page.getByText(/2026-12-04 at 18:00 IST/)).toBeVisible();
  await slider.press("ArrowLeft");
  const map = page.getByRole("group", {
    name: "Bengaluru schematic congestion map",
  });
  await map
    .getByRole("button", { name: "Indiranagar → Whitefield" })
    .press("Enter");
  await expect(page.getByLabel("Traffic corridor")).toHaveValue(
    "corridor-indiranagar--whitefield",
  );
  await expect(page.getByText(/2026-12-04 at 17:00 IST/)).toBeVisible();
  await page.getByLabel("Chart metric").selectOption("volume");
  await page.getByLabel("Chart period").selectOption("study");
  await expect(
    page.getByRole("img", { name: "Line chart in vehicles/h" }),
  ).toBeVisible();
  await page.getByText("Hourly records · 24").click();
  await expect(page.getByRole("rowheader", { name: "23:00" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
});
