/**
 * Photos to room (docs/10): a traced room is scaled from one measured wall and
 * then confirmed; colours and a floor texture come from a photo; a suggested
 * room opens as an estimated draft and changes nothing until accepted.
 */
import { expect, test, type Page } from "@playwright/test";

import { createRoom, jpeg, openTab } from "./helpers";

async function addPhoto(page: Page) {
  await page.getByLabel("Choose room photos").setInputFiles({
    name: "corner.jpg", mimeType: "image/jpeg", buffer: await jpeg(page),
  });
  await expect(page.getByTestId("photo-list").locator("li[data-status=ready] img").first())
    .toBeVisible({ timeout: 15_000 });
}

async function openRoomTab(page: Page) {
  const tab = page.getByRole("button", { name: "Room", exact: true });
  if ((await tab.getAttribute("aria-pressed")) !== "true") await tab.click();
}

test("a traced room is scaled from one measured wall, then confirmed measured", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: "Double bedroom" }).click();
  await page.getByLabel("Room name").fill("E2E traced room");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);
  await openRoomTab(page);

  const status = page.getByTestId("room-status");
  await expect(status).toHaveAttribute("data-status", "estimated");
  await expect(page.getByTestId("room-status-badge")).toHaveText("Room: Estimated");

  // Wall A is 350 cm in the template; the tape says 380 cm.
  await status.getByLabel("Wall", { exact: true }).selectOption({ index: 0 });
  await status.getByLabel("Measured length (cm)").fill("380");
  await status.getByRole("button", { name: "Scale the room" }).click();
  await expect(status).toHaveAttribute("data-status", "calibrated");
  await expect(status.getByRole("status")).toContainText("wall A is 380 cm");
  await expect(page.getByTestId("room-status-badge")).toHaveText("Room: Scaled from one wall");
  // The engine's reasons are in the fit check; then back to the room's panel.
  await openTab(page, "Fit");
  await expect(page.getByText("scaled from one measured wall")).toBeVisible();
  await openRoomTab(page);
  await expect(status.getByLabel("Wall", { exact: true })).toContainText("A · 380");

  // A photo is tagged with the walls it shows; the room says which still need one.
  await addPhoto(page);
  await expect(page.getByTestId("photo-coverage")).toContainText("note which walls it shows");
  await page.getByTestId("photo-list").getByRole("button", { name: "Room photo, open larger" }).click();
  const viewer = page.getByRole("dialog", { name: "Room photo" });
  await viewer.getByRole("button", { name: "Wall A" }).click();
  await expect(viewer.getByRole("button", { name: "Wall A" })).toHaveAttribute("aria-pressed", "true");
  await viewer.getByRole("button", { name: "Wall B" }).click();
  await expect(viewer.getByRole("button", { name: "Wall B" })).toHaveAttribute("aria-pressed", "true");
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("photo-coverage")).toHaveText("No photo yet of walls C and D.");

  // The photos sit beside the builder for tracing.
  await page.getByRole("button", { name: "Edit walls" }).click();
  await expect(page.getByTestId("photo-reference")).toContainText("Shows walls A, B.");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Confirming every wall is measured, saved and kept.
  await status.getByRole("checkbox").click();
  await expect(status).toHaveAttribute("data-status", "measured");
  await openTab(page, "Fit");
  await expect(page.getByRole("tabpanel", { name: "Fit" })).toBeVisible();
  await expect(page.getByText("scaled from one measured wall")).toBeHidden();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await page.reload();
  // A measured room needs no chip in the header.
  await expect(page.getByTestId("room-status-badge")).toHaveCount(0);
});

test("wall colours and a floor texture come from a photo and show in 3D", async ({ page }) => {
  await createRoom(page, "E2E photo surfaces");
  await openRoomTab(page);
  await addPhoto(page);

  const walls = page.getByTestId("look-walls");
  const swatch = walls.getByRole("button", { name: /^Walls: use #/ }).first();
  const hex = (await swatch.getAttribute("aria-label"))!.replace("Walls: use ", "");
  await swatch.click();
  await expect(walls).toContainText(hex);

  const floor = page.getByTestId("look-floor");
  await floor.getByRole("button", { name: "Texture from a photo" }).click();
  const dialog = page.getByRole("dialog", { name: "Make a floor texture from a photo" });
  await expect(dialog.getByRole("slider", { name: "Patch corner, top-left" })).toBeVisible();
  // Corners can be placed from the keyboard too.
  await dialog.getByRole("slider", { name: "Patch corner, top-left" }).press("ArrowLeft");
  await dialog.getByLabel("Width (cm)").fill("60");
  await dialog.getByLabel("Height (cm)").fill("60");
  const texture = page.waitForResponse((r) => /\/surfaces\/[^/]+\/image$/.test(new URL(r.url()).pathname));
  await dialog.getByRole("button", { name: "Make the texture" }).click();
  await expect(dialog).toBeHidden();
  await expect(floor).toContainText("Texture from a photo, repeats every 60 cm × 60 cm");
  expect((await texture).status()).toBe(200);
  await expect(floor.getByRole("img", { name: "Floor texture" })).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await page.reload();
  await openRoomTab(page);
  await expect(page.getByTestId("look-floor")).toContainText("repeats every 60 cm × 60 cm");
  await expect(page.getByTestId("look-walls")).toContainText(hex);
});

test("a suggested room opens as an estimated draft and changes nothing until Done", async ({ page }) => {
  await createRoom(page, "E2E suggested room");
  await openRoomTab(page);
  await addPhoto(page);

  const panel = page.getByTestId("room-suggestion");
  await expect(panel).toContainText("Test service");
  await panel.getByRole("button", { name: "Suggest from 1 photo" }).click();
  await expect(panel.getByRole("status")).toContainText("Test suggestion ready");
  await expect(panel).toContainText("Window 2: Window 2 does not fit on its 3500 mm wall.");
  await panel.getByRole("button", { name: "Check it in the room builder" }).click();

  await expect(page.getByTestId("suggested-room")).toContainText("estimated from your photos");
  await expect(page.getByTestId("photo-reference")).toBeVisible();
  // Nothing has changed yet.
  // A measured room needs no chip in the header.
  await expect(page.getByTestId("room-status-badge")).toHaveCount(0);

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("room-status-badge")).toHaveText("Room: Estimated");
  await expect(page.getByTestId("room-status")).toHaveAttribute("data-status", "estimated");
  await expect(page.getByText("Door 1").first()).toBeVisible();

  // One undo puts the measured room back.
  await page.getByRole("button", { name: "Undo" }).first().click();
  // A measured room needs no chip in the header.
  await expect(page.getByTestId("room-status-badge")).toHaveCount(0);
});
