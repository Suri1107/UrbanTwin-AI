import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/v1/users/travel", (r) =>
    r.fulfill({ json: { language: "en", saved: [] } }),
  );
});

const profile = {
  display_name: "Test owner",
  settings: { days: 7, metric: "temperature" },
  admin: true,
  demo: false,
};
test("owner operations show measured values", async ({ page }) => {
  await page.route("**/api/v1/users/me", (r) => r.fulfill({ json: profile }));
  await page.route("**/api/v1/admin/operations*", (r) =>
    r.fulfill({
      json: {
        active: 4,
        requests: 20,
        errors: 1,
        client_errors: 2,
        p95: 71,
        monitor: r.request().url().endsWith("?health=true")
          ? {
              checked_at: now,
              checks: [
                {
                  name: "Weather model",
                  status: "Stale",
                  stamp: now,
                  detail: "Check the hourly environment worker.",
                },
              ],
              routes: [
                {
                  path: "/api/v1/environment",
                  count: 3,
                  errors: 1,
                  last_error: now,
                  p95: 84,
                },
              ],
            }
          : undefined,
      },
    }),
  );
  await page.goto("/admin?view=live");
  await expect(page.getByText("4 active accounts")).toBeVisible();
  await page.getByRole("link", { name: "API performance" }).click();
  await expect(page.getByText("71 ms")).toBeVisible();
  await expect(page.getByText("Stale", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "/api/v1/environment" }),
  ).toContainText("84 ms");
  await page.route(
    "**/api/v1/admin/operations*",
    (r) => r.fulfill({ status: 503 }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText(/Health check unavailable/)).toBeVisible();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText("Stale", { exact: true })).toBeVisible();
  await expect(page.getByText(/Health check unavailable/)).toHaveCount(0);
});
const now = "2026-12-18T10:30:00Z";
test("owner sees sign-in limits and a damaged backup cannot appear current", async ({
  page,
}) => {
  await page.route("**/api/v1/users/me", (r) => r.fulfill({ json: profile }));
  let damaged = false;
  await page.route("**/api/v1/admin/operations*", (r) =>
    r.fulfill({
      json: {
        requests: 32,
        sessions: [],
        security: {
          failed: 2,
          denied: 1,
          limited: 3,
          lifetime_hours: 24,
          secure_cookie: false,
        },
        heartbeat: Date.now() / 1000,
        backup: Date.now() / 1000,
        recovery: r.request().url().endsWith("?backup=true")
          ? {
              state: damaged ? "Checksum mismatch" : "Verified",
              tables: damaged ? null : 42,
              size: damaged ? null : 3000000,
              failure: null,
            }
          : undefined,
      },
    }),
  );
  await page.goto("/admin?view=security");
  await expect(page.getByText("Rate limited", { exact: true })).toBeVisible();
  await page.goto("/admin?view=backup");
  await expect(page.getByText("42 tables matched")).toBeVisible();
  await expect(page.getByText("Verification current")).toBeVisible();
  damaged = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText("Checksum mismatch")).toBeVisible();
  await expect(page.getByText("Verification current")).toHaveCount(0);
});
const email = "visitor@example.invalid";
const summary = {
  engagement: {
    calendar: {
      since: "2026-11-01",
      days: [
        { day: "2026-11-30", tab: "metro", visits: 8 },
        { day: "2026-12-14", tab: "metro", visits: 20 },
        { day: "2026-12-14", tab: "traffic", visits: 12 },
        { day: "2026-12-15", tab: "environment", visits: 6 },
        { day: "2026-12-16", tab: "metro-guide", visits: 2 },
      ],
    },
    audience: [
      { scope: "all", people: 6, returning_count: 3 },
      { scope: "metro", people: 4, returning_count: 1 },
    ],
    cells: [
      { tab: "metro", weekday: 1, hour: 8, visits: 15 },
      { tab: "metro", weekday: 1, hour: 9, visits: 5 },
      { tab: "traffic", weekday: 1, hour: 8, visits: 12 },
      { tab: "environment", weekday: 2, hour: 10, visits: 6 },
      { tab: "metro-guide", weekday: 3, hour: 11, visits: 2 },
    ],
  },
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

test("shared entrance handles user, owner and account creation on one page", async ({
  page,
}) => {
  const user = { ...profile, admin: false };
  await page.route("**/api/v1/users/me", (r) => r.fulfill({ status: 401 }));
  await page.route("**/api/v1/auth/signin", (r) => r.fulfill({ json: user }));
  await page.route("**/api/v1/auth/signin?admin=true", (r) =>
    r.request().postDataJSON().email === email
      ? r.fulfill({ status: 403, json: { detail: "Choose Sign in as user." } })
      : r.fulfill({ json: profile }),
  );
  await page.route("**/api/v1/auth/signup", (r) =>
    r.fulfill({ status: 201, json: user }),
  );
  await page.route("**/api/v1/auth/signout", (r) => r.fulfill({ status: 204 }));
  await page.route("**/api/v1/admin/overview?**", (r) =>
    r.fulfill({ json: summary }),
  );
  await page.route("**/api/v1/activity", (r) => r.fulfill({ status: 204 }));
  await page.route("**/api/v1/analytics/history", (r) =>
    r.fulfill({ json: { series: [], days: 7 } }),
  );
  await page.route("**/api/v1/sensors", (r) => r.fulfill({ status: 503 }));
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const emailField = page.getByLabel("Email", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  for (const name of [
    "Sign in as Admin",
    "Sign in as User",
    "Create an Account",
  ])
    await expect(button(name)).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(3);
  await expect(page.locator("input, form, a")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(button("Sign in as Admin")).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await button("Sign in as Admin").click();
  await emailField.fill(email);
  await password.fill("test-input-only");
  await password.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Choose Sign in as user");
  await expect(page).toHaveURL("/");
  await button("Back").click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await button("Sign in as User").click();
  await expect(password).toHaveValue("");
  await emailField.fill(email);
  await password.fill("test-input-only");
  await button("Sign in").click();
  await expect(page).toHaveURL("/workspace");
  await expect(
    page.getByRole("heading", { name: "Command centre" }),
  ).toBeVisible();
  await button("Sign out").click();
  await expect(page).toHaveURL("/");
  await button("Sign in as Admin").click();
  await emailField.fill("owner@example.invalid");
  await password.fill("test-input-only");
  await button("Sign in").click();
  await expect(page).toHaveURL("/admin");
  await expect(
    page.getByRole("heading", { name: "Most visited tabs" }),
  ).toBeVisible();
  await button("Sign out").click();
  await button("Create an Account").click();
  await expect(page).toHaveURL("/");
  await page.getByLabel("Display name").fill("Visitor");
  await emailField.fill(email);
  await password.fill("test-input-only");
  await button("Create an Account").click();
  await expect(page).toHaveURL("/workspace");
  await expect(
    page.getByRole("heading", { name: "Command centre" }),
  ).toBeVisible();
});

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
  await expect(page.locator(".engage-ring")).toHaveText("50%");
  const calendar = page.locator(".visit-calendar");
  await expect(calendar.locator("button")).toHaveCount(365);
  await expect(calendar.locator("h3")).toContainText("48 visits");
  await calendar.getByRole("button", { name: /14 December 2026/ }).hover();
  await expect(calendar.locator("strong")).toContainText(
    "14 December 2026 · 32 visits",
  );
  await page.getByLabel("Visit calendar month").selectOption("2026-12");
  await expect(calendar.locator("button")).toHaveCount(18);
  await calendar.getByRole("button", { name: /14 December 2026/ }).click();
  await page.keyboard.press("ArrowDown");
  await expect(calendar.locator("strong")).toContainText(
    "15 December 2026 · 6 visits",
  );
  await page.getByRole("button", { name: "Show hourly" }).click();
  await expect(page.locator(".engage-time h3")).toContainText("27 visits");
  await page.getByLabel("Filter visit patterns by tab").selectOption("metro");
  await expect(calendar.locator("h3")).toContainText("20 visits");
  await expect(page.locator(".engage-ring")).toHaveText("25%");
  await expect(page.locator(".engage-time h3")).toContainText("15 visits");
  await page
    .locator('.engage-map button[aria-pressed="true"]')
    .press("ArrowRight");
  await expect(page.locator(".engage-time strong")).toContainText("5 visits");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Hourly CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^visits-metro-/);
  const csv = await (await file.createReadStream()).toArray();
  const rows = Buffer.concat(csv).toString().split("\r\n");
  expect(rows).toHaveLength(169);
  expect(rows[9]).toContain("metro,false,Mon,8,15");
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
    page.getByRole("heading", { name: "Welcome", exact: true }),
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
