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
});
