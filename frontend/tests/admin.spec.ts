import { expect, test } from "@playwright/test";

const profile = {
  display_name: "Test owner",
  settings: { days: 7, metric: "temperature" },
  admin: true,
  demo: false,
};
const now = "2026-12-18T10:30:00Z";
const email = "visitor@example.invalid";
const summary = {
  registered: 18,
  logins: 9,
  active: 6,
  visits: 40,
  as_of: now,
  tabs: [
    { tab: "metro", total: 20 },
    { tab: "traffic", total: 12 },
    { tab: "environment", total: 6 },
    { tab: "metro-guide", total: 2 },
  ],
  daily: [1, 4, 9, 6, 10, 3, 7].map((visits, i) => ({
    day: "2026-12-" + (12 + i),
    visits,
    active: 1,
    logins: i === 6 ? 3 : 1,
  })),
  actions: [
    { kind: "metro_trip", total: 14 },
    { kind: "signin", total: 9 },
    { kind: "guide_place", total: 6 },
    { kind: "route", total: 2 },
  ],
  accounts: [
    {
      id: 16,
      display_name: "Visitor",
      email,
      admin: false,
      created_at: now,
      last_login: now,
      last_seen: now,
      visits: 3,
    },
  ],
  event_count: 1,
  events: [
    {
      id: 8,
      user_id: 16,
      email,
      kind: "view",
      tab: "traffic",
      created_at: now,
    },
  ],
};

test("owner can compare tabs, change periods and open account activity", async ({
  page,
}) => {
  const actions: unknown[] = [];
  await page.route("**/api/v1/users/me", (r) => r.fulfill({ json: profile }));
  await page.route("**/api/v1/activity", (r) => {
    actions.push(r.request().postDataJSON());
    return r.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/admin/overview?**", (r) =>
    r.fulfill({ json: summary }),
  );
  await page.goto("/workspace?view=settings");
  await expect.poll(() => actions).toEqual([{ action: "settings" }]);
  await page.getByRole("link", { name: /Admin dashboard/ }).click();
  await expect(
    page.getByRole("heading", { name: "Most visited tabs" }),
  ).toBeVisible();
  await expect(page.locator(".owner-rank").first()).toContainText(
    "Namma Metro",
  );
  await expect(page.locator(".owner-rank").first()).toContainText("50%");
  await page.getByLabel("Daily metric").selectOption("logins");
  await expect(page.locator("output")).toContainText("18 Dec · 3");
  await page.getByLabel("Inspect day").press("Home");
  await expect(page.locator("output")).toContainText("12 Dec · 1");
  const period = page.waitForRequest(/overview\?days=30/);
  await page.getByRole("button", { name: "30 days" }).click();
  await period;
  const demo = page.waitForRequest(/overview\?days=30&demos=true/);
  await page.getByRole("checkbox").check();
  await demo;
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".owner-stack")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.getByRole("link", { name: /Registered accounts/ }).click();
  const history = page.waitForRequest(/overview\?days=30&demos=true&member=16/);
  await page.getByRole("link", { name: /visitor@example.invalid/ }).click();
  await history;
  await expect(page.getByText("Viewed Traffic intelligence")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  expect(actions).toEqual([{ action: "settings" }]);
  await page.route("**/api/v1/admin/overview?**", (r) =>
    r.fulfill({ status: 401 }),
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Owner sign in" }),
  ).toBeVisible();
  await expect(page.getByText(email, { exact: false })).toHaveCount(0);
});

test("regular sessions cannot open an owner deep link", async ({ page }) => {
  let requested = false;
  await page.route("**/api/v1/users/me", (r) =>
    r.fulfill({ json: { ...profile, admin: false } }),
  );
  await page.route("**/api/v1/admin/**", (r) => {
    requested = true;
    return r.fulfill({ status: 403 });
  });
  await page.goto("/admin?view=accounts");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  expect(requested).toBe(false);
});
