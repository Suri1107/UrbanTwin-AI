import { expect, test } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/users/voice", (r) =>
    r.fulfill({ json: { available: false } }),
  );
  test.skip(process.env.URBANTWIN_GUIDE_TESTS !== "1");
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test("voice error recovery separates service failures from mic permissions", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let attempts = 0;
    class Recognition {
      static async available() {
        return "available";
      }
      processLocally = false;
      onerror?: (event: { error: string }) => void;
      start() {
        this.onerror?.({ error: attempts++ === 0 ? "network" : "not-allowed" });
      }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Recognition });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => ({
        getAudioTracks: () => [{ readyState: "live" }],
        getTracks: () => [
          { stop: () => (document.body.dataset.released = "yes") },
        ],
      }),
    });
  });
  await page.goto("/workspace?view=settings");
  await page.getByText("Try a demo").click();
  const voice = page.getByRole("button", { name: "Voice assistant" });
  await voice.click();
  await expect(page.getByRole("alert")).toContainText("could not connect");
  await expect(page.getByText(/Try on-device speech/)).toBeVisible();
  await page.getByRole("button", { name: "Check microphone" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-released", "yes");
  await voice.click();
  await expect(page.getByRole("alert")).toContainText(
    "Microphone access blocked",
  );
  await page.getByRole("button", { name: "Dictate or type" }).click();
  const field = page.getByRole("textbox", { name: "Voice command" });
  await expect(field).toBeFocused();
  await field.fill("Open weather.");
  await field.press("Enter");
  await expect(page).toHaveURL(/view=environment/);
});

test("English commands after a language change select real metro stops", async ({
  page,
}) => {
  await page.goto("/workspace?view=settings");
  await page.getByText("Try a demo").click();
  const command = async (phrase: string) => {
    const input = page.getByLabel("Voice command", { exact: true });
    await input.fill(phrase);
    await input.press("Enter");
  };
  await command("Open language selection");
  await expect(
    page.getByRole("heading", { name: "Choose your language" }),
  ).toBeVisible();
  for (const [name, code] of [
    ["Kannada", "kn"],
    ["Hindi", "hi"],
  ]) {
    await command("Change the language to " + name);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
  }
  for (const tab of ["Namma Metro", "AI trip planner"]) {
    await command("Open " + tab);
    await expect(page).toHaveURL(
      tab === "Namma Metro" ? /view=metro$/ : /view=planner$/,
    );
    const from = page.locator('[data-voice-station="from"]');
    const to = page.locator('[data-voice-station="to"]');
    await expect(from).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    await command("From station, choose station.");
    await expect(from).toBeFocused();
    await command(
      tab === "Namma Metro"
        ? "From station Gyana Bharathi"
        : "From station Jnanabharathi",
    );
    await expect(from.locator("option:checked")).toHaveText("Jnanabharathi");
    await command(
      tab === "Namma Metro"
        ? "To station Challa Gatta"
        : "To station Challaghatta",
    );
    await expect(to.locator("option:checked")).toHaveText("Challaghatta");
  }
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
