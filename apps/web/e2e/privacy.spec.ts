/** The privacy page: reachable signed out, and honest that it is a draft until filled in. */
import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the privacy page is linked from the landing page and marks what is missing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy", level: 1 })).toBeVisible();

  // The operator's details are not set in this repository, so it says so.
  await expect(page.getByTestId("privacy-draft")).toContainText("Draft.");
  await expect(page.getByTestId("missing-detail").first()).toBeVisible();
  await expect(page.getByTestId("kept-item").filter({ hasText: "Photos of your rooms and furniture" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who else handles your data" })).toBeVisible();
});
