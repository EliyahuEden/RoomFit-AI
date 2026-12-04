/** The welcome page for signed-out visitors. Its sample results are the engine's own. */
import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the sample room shows three checked ways to arrange it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your space. Reimagined." })).toBeVisible();
  const sample = page.getByTestId("sample-room");
  // The hero shows no problem: every arrangement on it passes.
  await expect(sample.getByTestId("sample-status")).toHaveText("Passed all checks");
  await expect(sample).not.toContainText("Wardrobe stops Door");
  await expect(sample.getByRole("button", { name: "As it is" })).toHaveCount(0);

  for (const option of ["Option B", "Option C", "Option A"]) {
    await sample.getByRole("button", { name: option }).click();
    await expect(sample.getByTestId("sample-status")).toHaveText("Passed all checks");
  }
  // Wide screens show the 3D view beside the plan from the start.
  await expect(sample.getByRole("button", { name: "See it in 3D" })).toHaveCount(0);
  await expect(sample.getByRole("img", { name: /3D view of the room/ })).toBeVisible();

  await expect(page.getByTestId("band-sign-in")).toBeVisible();
  const starts = page.getByRole("link", { name: "Start designing" });
  await expect(starts).toHaveCount(2);
  for (const start of await starts.all()) await expect(start).toHaveAttribute("href", /\/api\/auth\/login/);
  await expect(page.getByRole("heading", { name: "What it checks, and what it doesn’t" })).toBeVisible();
});

test("explore demo gives the sample room the stage, and Escape gives it back", async ({ page }) => {
  await page.goto("/");
  const sample = page.getByTestId("sample-room");
  await page.getByRole("button", { name: "Explore demo" }).last().click();
  const close = sample.getByRole("button", { name: "Close demo" });
  await expect(close).toBeFocused();
  await expect(page.getByRole("heading", { name: "Your space. Reimagined." })).toBeHidden();
  // The engine's results stay with the room while exploring.
  await sample.getByRole("button", { name: "Option B" }).click();
  await expect(sample.getByTestId("sample-status")).toHaveText("Passed all checks");
  await close.press("Escape");
  await expect(page.getByRole("heading", { name: "Your space. Reimagined." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start designing" }).first()).toBeFocused();
});

test("walking through the sample room stops at the walls", async ({ page }) => {
  await page.goto("/");
  const sample = page.getByTestId("sample-room");
  await sample.getByRole("button", { name: "Walk", exact: true }).click();
  const canvas = sample.locator("canvas");
  await expect(canvas).toHaveAttribute("data-walk", /^\d+,\d+$/);
  const at = async () => (await canvas.getAttribute("data-walk"))!.split(",").map(Number) as [number, number];
  const start = await at();
  await sample.getByRole("button", { name: "Walk forward" }).click();
  await expect.poll(async () => (await at())[1]).toBeLessThan(start[1]);
  // Hold a turn and walk on: the 360 x 320 cm room keeps the eye 22 cm from every wall.
  await sample.getByRole("application").focus();
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(800);
  await page.keyboard.up("ArrowRight");
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(4000);
  await page.keyboard.up("ArrowUp");
  const [x, y] = await at();
  expect(x).toBeGreaterThanOrEqual(220);
  expect(x).toBeLessThanOrEqual(3600 - 220);
  expect(y).toBeGreaterThanOrEqual(220);
  expect(y).toBeLessThanOrEqual(3200 - 220);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("3D loads only when asked for", async ({ page }) => {
    await page.goto("/");
    const sample = page.getByTestId("sample-room");
    await expect(sample.getByRole("img", { name: /3D view of the room/ })).toHaveCount(0);
    await sample.getByRole("button", { name: "See it in 3D" }).click();
    await expect(sample.getByRole("img", { name: /3D view of the room/ })).toBeVisible();
  });
});
