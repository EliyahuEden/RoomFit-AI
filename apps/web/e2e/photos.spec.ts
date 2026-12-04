/**
 * Starting a room from photos: rough sizes stay marked as estimates until
 * measured, and photos are private references that never set a size.
 */
import { expect, test } from "@playwright/test";

import { jpeg, openTab } from "./helpers";

test("an estimated room with photos passes only once measured", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("link", { name: "No measurements yet? Start from photos" }).click();
  await expect(page.getByRole("heading", { name: "Start a room from photos" })).toBeVisible();
  await page.getByLabel("Room name").fill("E2E photo room");
  await page.getByLabel("Room width (cm)").fill("380");
  await page.getByLabel("Room depth (cm)").fill("300");
  await page.getByLabel("Ceiling height (cm)").fill("250");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);

  // Opens on the room's measurements, marked as estimates.
  const notice = page.getByTestId("room-status");
  await expect(notice).toHaveAttribute("data-status", "estimated");
  await expect(notice).toContainText("Room size: Estimated");
  await expect(page.getByTestId("fit-status")).toHaveText(/partly checked/);
  // The engine's reasons are in the fit check.
  await openTab(page, "Fit");
  await expect(page.getByText("The room's size is estimated.")).toBeVisible();
  // Back to the room's panel: on this screen the two drawers take turns.
  await page.getByRole("button", { name: "Room", exact: true }).click();

  // A photo is cleaned in the background, then shown.
  await page.getByLabel("Choose room photos").setInputFiles({
    name: "corner.jpg", mimeType: "image/jpeg", buffer: await jpeg(page),
  });
  const list = page.getByTestId("photo-list");
  await expect(list.locator("li[data-status=ready] img")).toBeVisible({ timeout: 15_000 });
  await list.getByRole("button", { name: "Room photo, open larger" }).click();
  const viewer = page.getByRole("dialog", { name: "Room photo" });
  await expect(viewer.getByRole("img", { name: "Room photo" })).toBeVisible();
  await expect(viewer).toContainText("1600 × 1200 pixels");
  await viewer.getByRole("button", { name: "Close" }).click();

  // Something labelled a photo that isn't one is refused.
  await page.getByLabel("Choose room photos").setInputFiles({
    name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not really a photo"),
  });
  await expect(page.getByRole("alert").filter({ hasText: "notes.jpg" })).toContainText("JPEG, PNG or WebP");

  // Confirming the measurements removes the estimate, and it is saved.
  // The box turns into "Measured" once ticked, so this is a click rather than check().
  await notice.getByRole("checkbox").click();
  await expect(notice).toHaveAttribute("data-status", "measured");
  await expect(notice.getByRole("checkbox")).toHaveCount(0);
  await openTab(page, "Fit");
  await expect(page.getByRole("tabpanel", { name: "Fit" })).toBeVisible();
  await expect(page.getByText("The room's size is estimated.")).toBeHidden();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await page.reload();
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await expect(page.getByTestId("room-status")).toHaveAttribute("data-status", "measured");

  // Deleting the photo removes it.
  await page.getByTestId("photo-list").getByRole("button", { name: "Room photo, open larger" }).click();
  await page.getByRole("dialog", { name: "Room photo" }).getByRole("button", { name: "Delete photo" }).click();
  await expect(page.getByTestId("photo-list")).toHaveCount(0);
});

test("rooms entered from measurements are not marked as estimates", async ({ page }) => {
  await page.goto("/new");
  await expect(page.getByRole("heading", { name: "Measure a new room" })).toBeVisible();
  await page.getByLabel("Room name").fill("E2E measured room");
  await page.getByLabel("Room width (cm)").fill("400");
  await page.getByLabel("Room depth (cm)").fill("300");
  await page.getByLabel("Ceiling height (cm)").fill("260");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await expect(page.getByTestId("room-status")).toHaveAttribute("data-status", "measured");
});
