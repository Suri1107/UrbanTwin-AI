import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Needs seeded PostgreSQL",
  );
  // Keep the local API available while external browser requests and the station feed fail.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== new URL(baseURL!).origin ||
      url.pathname === "/api/v1/environment/station" ||
      url.pathname === "/api/v1/environment/current"
    )
      return route.abort("internetdisconnected");
    return route.continue();
  });
});
async function openSection(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Workspace sections" })
    .getByRole("link", { name, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name, exact: true, level: 1 }),
  ).toBeVisible();
}

test("saved weather, closure, copilot and downloaded report agree without external services", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=environment");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(
    page.getByText(/Current update unavailable. Archive/),
  ).toBeVisible();
  await expect(
    page.getByText(/No airport observation available/),
  ).toBeVisible();
  await openSection(page, "Simulation lab");
  await page
    .getByLabel("Affected corridor")
    .selectOption({ label: "Indiranagar → Whitefield" });
  await page.getByLabel("Study date").fill("2026-12-04");
  await page.getByRole("button", { name: "Run and save scenario" }).click();
  await expect(
    page.getByRole("row", { name: /Unreachable trips/ }),
  ).toContainText("1,810");
  const id = await page.getByLabel("Saved runs").inputValue();
  expect(id).toMatch(/^\d+$/);
  await openSection(page, "City copilot");
  await page
    .getByRole("button", { name: "Summarize my latest simulation." })
    .click();
  await expect(
    page.getByRole("link", { name: /Saved simulation/ }),
  ).toHaveAttribute("href", "/api/v1/simulations/" + id);
  const answer = await page.locator("article.city-inspector p").innerText();
  expect(answer).toContain("1,810 trips had no route");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.setViewportSize({ width: 1024, height: 768 });
  await openSection(page, "Reports");
  await page.getByRole("button", { name: "Generate report" }).click();
  const link = page.getByRole("link", { name: "JSON", exact: true });
  await expect(link).toBeVisible();
  await page.reload();
  const download = page.waitForEvent("download");
  await link.click();
  const file = await download;
  const snapshot = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(snapshot.sections).toContainEqual(
    expect.objectContaining({
      tool: "simulation",
      url: "/api/v1/simulations/" + id,
      text: answer,
    }),
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1024);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
  await expect(page.locator("article.city-inspector")).toHaveCount(0);
});

test("a lost session clears report history and permits a fresh login", async ({
  page,
  context,
}) => {
  await page.goto("/workspace?view=reports");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page.getByRole("button", { name: "Generate report" }).click();
  const link = page.getByRole("link", { name: "PDF", exact: true });
  await expect(link).toBeVisible();
  await context.clearCookies();
  await link.click();
  await expect(page.getByRole("button", { name: "Try a demo" })).toBeVisible();
  await expect(link).toHaveCount(0);
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(page.getByText("No reports saved yet.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
});
