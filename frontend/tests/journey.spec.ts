import { expect, test } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  test.skip(process.env.URBANTWIN_GUIDE_TESTS !== "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test("voice opens planner and matches journey request", async ({ page }) => {
  await page.addInitScript(() => {
    class Recognition {
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        this.onresult?.({
          results: [
            [
              {
                transcript: location.search.includes("planner")
                  ? "Cheapest trip from Kengeri to Lalbagh"
                  : "Open planner",
              },
            ],
          ],
        });
        this.onend?.();
      }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Recognition });
  });
  await page.goto("/workspace?view=settings");
  await page.getByText("Try a demo").click();
  await page.getByRole("button", { name: "Voice assistant" }).click();
  await expect(page.getByLabel("Journey request")).toBeVisible();
  await page.keyboard.press("Alt+Shift+v");
  await expect(page.locator(".plan-results")).toContainText("Suggested", {
    timeout: 30000,
  });
  await expect(page.getByLabel("Priority")).toHaveValue("cheapest");
  await expect(page.locator(".plan-results .journey-row")).toHaveCount(4);
  await expect(page.locator(".plan-results a")).toHaveAttribute(
    "href",
    /from=kengeri&to=lalbagh/,
  );
});
test("city layers switch and display saved data", async ({ page }) => {
  await page.goto("/workspace?view=map");
  await page.getByText("Try a demo").click();
  await page
    .getByRole("combobox", { name: "3D lighting" })
    .selectOption("night");
  await expect(page.locator('canvas[data-lighting="night"]')).toBeVisible({
    timeout: 20000,
  });
  await page
    .getByRole("combobox", { name: "City heatmap" })
    .selectOption("relative_humidity_2m");
  await expect(page.locator(".city-layers")).toContainText("Saved model");
});
test("GPS creates a route only after opt-in and can be stopped", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    latitude: 12.975,
    longitude: 77.572,
    accuracy: 10,
  });
  await page.goto("/workspace?view=emergency");
  await page.getByText("Try a demo").click();
  await page
    .getByRole("combobox", { name: "Metro station" })
    .selectOption("majestic");
  await page.locator(".journey-row").first().click();
  await expect(page.locator(".begin-trip")).toBeVisible({ timeout: 30000 });
  const sent = page.waitForRequest(
    (r) =>
      r.url().endsWith("users/station-route") &&
      r.postDataJSON().start[0] === 77.572,
  );
  await page.getByText("Navigate with GPS").click();
  await sent;
  await expect(page.locator(".trip-step")).toBeVisible();
  await page.getByText("Stop GPS").click();
  await expect(page.locator(".begin-trip")).toBeVisible();
});
