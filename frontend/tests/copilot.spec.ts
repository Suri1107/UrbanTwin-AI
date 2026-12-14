import { expect, test } from "@playwright/test";
test("copilot cites the traffic study and reopens the saved answer", async ({
  page,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the saved study",
  );
  await page.goto("/workspace?view=copilot");
  await page.getByRole("button", { name: "Try a demo" }).click();
  await page
    .getByRole("button", { name: "Which zone has the highest congestion?" })
    .click();
  await expect(page.getByText(/highest mean speed loss/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("link", { name: /Synthetic corridor study/ }),
  ).toBeVisible();
  await expect(page.locator(".reply-context")).toContainText(
    "Synthetic corridor study",
  );
  await page
    .getByRole("button", { name: "What about 08:00?", exact: true })
    .click();
  const latest = page.locator("article.city-inspector").first();
  await expect(latest).toContainText("08:00 IST");
  await expect(latest.getByRole("link")).toHaveAttribute(
    "href",
    /snapshot\?day=\d{4}-\d{2}-\d{2}&hour=8$/,
  );
  await page
    .getByRole("button", { name: "How was this calculated?", exact: true })
    .click();
  await expect(latest).toContainText("grouped synthetic corridors");
  await expect(latest).toContainText("08:00 IST");
  await page.getByRole("button", { name: "New question" }).click();
  await expect(page.locator(".reply-context")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Reply to Which zone has the highest congestion?",
    })
    .click();
  await page.getByLabel("Your question").fill("What about 6 pm?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(latest).toContainText("18:00 IST");
  await page.getByRole("button", { name: "Sign out" }).click();
});

test("an offline reply follows the selected closure after saving a different scenario", async ({
  page,
  baseURL,
}) => {
  test.skip(
    process.env.URBANTWIN_SPATIAL_TESTS !== "1",
    "Requires the saved study",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === new URL(baseURL!).origin
      ? r.continue()
      : r.abort(),
  );
  await page.goto("/workspace?view=copilot");
  await page.getByRole("button", { name: "Try a demo" }).click();
  const start = page.getByRole("button", {
    name: "Summarize my latest simulation.",
    exact: true,
  });
  await expect(start).toBeVisible();
  const save = async (kind: string) => {
    const res = await page.request.post("/api/v1/simulations", {
      headers: { "X-UrbanTwin-Request": "workspace" },
      data: {
        kind,
        day: "2026-12-04",
        road: "corridor-indiranagar--whitefield",
        amount: kind === "closure" ? 0 : 10,
      },
    });
    expect(res.status()).toBe(201);
    return res.json();
  };
  const closure = await save("closure");
  await start.click();
  const latest = page.locator("article.city-inspector").first();
  await expect(latest).toContainText("1,810 trips had no route");
  const surge = await save("surge");
  await page.reload();
  await page
    .getByRole("button", { name: "What about 09:00?", exact: true })
    .click();
  await expect(latest).toContainText("09:00 IST");
  await page
    .getByRole("button", { name: "Compare with the baseline", exact: true })
    .click();
  await expect(latest).toContainText("baseline had 0 unreachable");
  await expect(latest.getByRole("link")).toHaveAttribute(
    "href",
    "/api/v1/simulations/" + closure.id,
  );
  await expect(page.locator(".reply-context")).toContainText("09:00 IST");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "New question" }).click();
  await start.click();
  await expect(latest.getByRole("link")).toHaveAttribute(
    "href",
    "/api/v1/simulations/" + surge.id,
  );
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(start).toBeVisible();
  await expect(page.locator("article.city-inspector")).toHaveCount(0);
  await expect(page.locator(".reply-context")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
});
