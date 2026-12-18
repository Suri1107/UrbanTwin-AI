import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";
test("explore chronological forecast results and the next study hour on mobile", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the saved forecast run",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=predictions");
  await startTestSession(page);
  await expect(page.getByText(/2,016 corridor-hours/)).toBeVisible();
  await page.getByLabel("Evaluation period").selectOption("validation");
  await expect(page.getByText(/1,152 corridor-hours/)).toBeVisible();
  await page
    .getByLabel("Forecast corridor")
    .selectOption({ label: "Indiranagar → Whitefield" });
  await page.getByLabel("Study day (IST)").selectOption("2026-12-04");
  await page.getByLabel("Comparison baseline").selectOption("profile");
  await page.getByRole("slider", { name: "Inspect hour" }).press("End");
  await expect(
    page.getByText("4 Dec 2026, 23:00 IST · vehicles/hour"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "7 Dec 2026, 00:00 IST" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
});
