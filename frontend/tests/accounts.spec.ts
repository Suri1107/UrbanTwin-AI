import { expect, test } from "@playwright/test";

test("demo opens private daily graphs and keeps preferences across a reload", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the seeded PostGIS pipeline",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByRole("heading", { name: "Daily mean temperature" }),
  ).toBeVisible();
  await page.getByLabel("Display name").fill("My study");
  await page.getByLabel("Metric", { exact: true }).selectOption("pm25");
  await page.getByLabel("History window").selectOption("14");
  await page.getByRole("button", { name: "Save preferences" }).click();
  const chart = page.getByRole("region", { name: "Daily mean PM2.5" });
  for (const name of ["Scatter", "Area", "Bar", "Line"]) {
    await chart.getByRole("button", { name, exact: true }).click();
    await expect(
      chart.getByRole("img", { name: name + " chart in µg/m³" }),
    ).toBeVisible();
  }
  await chart.getByRole("button", { name: "Pie", exact: true }).click();
  await expect(chart.getByText("Coverage of 14 days")).toBeVisible();
  await expect(
    chart.getByRole("button", { name: /Missing days/ }),
  ).toBeVisible();
  await chart.getByRole("button", { name: "Line", exact: true }).click();
  await chart.getByRole("slider").press("End");
  await expect(chart.locator("output")).toContainText("µg/m³");
  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("My study");
  await expect(page.getByLabel("History window")).toHaveValue("14");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
});
