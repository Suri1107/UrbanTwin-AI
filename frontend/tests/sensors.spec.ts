import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";

test("sensor images match each instrument on mobile and desktop", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires seeded sensors",
  );
  await page.goto("/workspace?view=sensors");
  await startTestSession(page);
  const cards = page.locator(".sensor-bank button");
  await expect(cards).toHaveCount(7);
  for (const width of [375, 1366]) {
    await page.setViewportSize({ width, height: 850 });
    for (const card of await cards.all()) {
      const photo = card.locator("img");
      await expect(photo).toHaveJSProperty("complete", true);
      expect(
        await photo.evaluate((img) => (img as HTMLImageElement).naturalWidth),
      ).toBeGreaterThan(0);
      await expect(photo).toHaveAttribute("src", /[.]webp$/);
      await expect(card.locator(".sensor-description")).toHaveText(/.+/);
      await card.click();
      await expect(page.locator(".sensor-reference figcaption")).toHaveText(
        await card.locator(".sensor-model").innerText(),
      );
      await expect(page.locator(".sensor-reference img")).toHaveAttribute(
        "src",
        (await photo.getAttribute("src"))!,
      );
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("inspect persisted sensor faults and resume the event stream on mobile", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires a seeded sensor network",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/workspace?view=sensors&sensor=virtual-speed");
  await startTestSession(page);
  await expect(
    page.getByRole("heading", { name: "East avenue radar" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Sensor history in km/h" }),
  ).toBeVisible();
  const event = await page.evaluate(
    () =>
      new Promise<{ tick: number; status: string }>((resolve, reject) => {
        const s = new EventSource("/api/v1/sensors/events?after=11");
        const timer = setTimeout(() => {
          s.close();
          reject(Error("No SSE frame"));
        }, 8000);
        s.addEventListener("frame", (e) => {
          clearTimeout(timer);
          s.close();
          const f = JSON.parse((e as MessageEvent).data);
          resolve({
            tick: f.tick,
            status: f.devices.find(
              (d: { id: string }) => d.id === "virtual-speed",
            ).status,
          });
        });
      }),
  );
  expect(event).toEqual({ tick: 12, status: "Fault" });
  await page.getByRole("button", { name: /Traffic volume/ }).click();
  await expect(
    page.getByRole("heading", { name: "West gate loop" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Sensor history in vehicles/min" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await expect(
    page.getByRole("link", { name: "Locate on city map" }),
  ).toHaveAttribute("href", /sensor=virtual-volume/);
  await page.getByRole("button", { name: "Sign out" }).click();
});
