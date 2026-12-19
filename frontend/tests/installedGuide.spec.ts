import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { startTestSession } from "./testSession";

test("installed metro guide includes all stations offline", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.URBANTWIN_GUIDE_TEST !== "1",
    "Requires installed Bengaluru data",
  );
  await page.goto("/workspace?view=offline");
  await startTestSession(page);
  const data = await (await page.request.get("/api/v1/city/metro")).json();
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download offline guide" }).click();
  const html = await readFile(await (await file).path(), "utf8");
  await page.getByRole("button", { name: "Sign out" }).click();
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.setContent(html);
  await expect(offline.locator("svg circle")).toHaveCount(
    data.network.stations.length,
  );
  await expect(offline.locator("svg polyline")).toHaveCount(
    data.network.lines.length,
  );
  await expect(offline.locator("section")).toHaveCount(
    data.network.stations.length,
  );
  await expect(offline.locator("body")).toContainText("hospital");
  await expect(offline.locator("script")).toHaveCount(0);
});
