import { startTestSession } from "./testSession";
import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";

test("synthetic speech through the capture worklet and Windows recognizer opens weather", async ({
  page,
}) => {
  const fixture = "../.local/test-weather.wav";
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1" ||
      !existsSync(fixture) ||
      !existsSync("../.local/UrbanTwinVoice.exe"),
  );
  await page.route("**/test-weather.wav", (r) =>
    r.fulfill({ path: fixture, contentType: "audio/wav" }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const context = new AudioContext();
        await context.resume();
        const out = context.createMediaStreamDestination();
        const source = context.createBufferSource();
        source.buffer = await context.decodeAudioData(
          await (await fetch("/test-weather.wav")).arrayBuffer(),
        );
        source.connect(out);
        source.start(context.currentTime + 0.5);
        return out.stream;
      },
    });
  });
  await page.goto("/workspace?view=settings");
  await startTestSession(page);
  await expect(page.getByLabel("Speech engine")).toHaveValue("windows");
  const result = page.waitForResponse(
    (r) => r.url().endsWith("/users/voice") && r.request().method() === "POST",
    { timeout: 16000 },
  );
  await page
    .getByRole("button", { name: "Voice assistant", exact: true })
    .click();
  const response = await result;
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/view=environment/);
  await expect(
    page.getByRole("heading", { name: "Environment", level: 1 }),
  ).toBeVisible();
});
