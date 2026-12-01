/** The welcome page for signed-out visitors. Its sample results are the engine's own. */
import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the sample room shows a problem and two checked fixes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Know what fits before you move it." })).toBeVisible();
  const sample = page.getByTestId("sample-room");
  await expect(sample.getByTestId("sample-status")).toHaveText("3 conflicts");
  await expect(sample).toContainText("Wardrobe stops Door");

  for (const option of ["Option A", "Option B"]) {
    await sample.getByRole("button", { name: option }).click();
    await expect(sample.getByTestId("sample-status")).toHaveText("Passed all checks");
  }
  await sample.getByRole("button", { name: "See it in 3D" }).click();
  await expect(sample.getByRole("img", { name: /3D view of the room/ })).toBeVisible();

  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan your room" })).toHaveAttribute("href", /\/api\/auth\/login/);
  await expect(page.getByRole("heading", { name: "What it checks, and what it doesn’t" })).toBeVisible();
});
