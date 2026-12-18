import { expect, type Page } from "@playwright/test";

// Use temporary test data without adding a public demo button.
export async function startTestSession(page: Page) {
  await expect(
    page.getByRole("button", { name: "Sign in as User", exact: true }),
  ).toBeVisible();
  const response = await page.request.post("/api/v1/auth/demo", {
    headers: { "X-UrbanTwin-Request": "workspace" },
  });
  expect(response.status()).toBe(201);
  await page.reload();
}
