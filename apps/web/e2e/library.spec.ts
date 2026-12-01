/**
 * The furniture library: save your own piece with real sizes and a photo,
 * take its colour from the photo, and add it to a room.
 */
import { expect, test } from "@playwright/test";

import { createRoom, jpeg, planItem } from "./helpers";

test("a saved piece takes its colour from its photo and goes into any room", async ({ page }) => {
  await createRoom(page, "E2E library room");
  await page.getByRole("button", { name: "My furniture" }).click();
  await page.getByRole("button", { name: "Save a piece from a photo" }).click();

  const form = page.getByRole("form", { name: "Save a piece" });
  await form.getByLabel("Photo of the piece").setInputFiles({
    name: "desk.jpg", mimeType: "image/jpeg", buffer: await jpeg(page),
  });
  await form.getByLabel("Looks most like").selectOption("four-leg-desk");
  await form.getByLabel("Name").fill("E2E walnut desk");
  await form.getByLabel("Width (cm)").fill("120");
  await form.getByLabel("Depth (cm)").fill("60");
  await form.getByLabel("Height (cm)").fill("74");
  await form.getByLabel("I measured these sizes myself").check();
  await form.getByRole("button", { name: "Save piece" }).click();

  const piece = page.getByTestId("library-piece").filter({ hasText: "E2E walnut desk" });
  await expect(piece.getByRole("img", { name: "Photo of E2E walnut desk" })).toBeVisible({ timeout: 15_000 });
  await expect(piece).toContainText("120×60×74 cm");
  const colours = piece.getByRole("radiogroup", { name: "Colour of E2E walnut desk" });
  await expect(colours.getByRole("radio", { name: "Finish colour" })).toHaveAttribute("aria-checked", "true");
  await piece.getByRole("button", { name: "Use suggested" }).click();
  await expect(colours.getByRole("radio", { name: /suggested/ })).toHaveAttribute("aria-checked", "true");

  await piece.getByRole("button", { name: "Add to room" }).click();
  await expect(planItem(page, "E2E walnut desk")).toHaveCount(1);
  await page.getByRole("tab", { name: "Item" }).click();
  await expect(page.getByRole("radio", { name: "Colour from your photo" })).toBeVisible();
  await expect(page.getByText("Sizes confirmed by you.")).toBeVisible();

  // The library belongs to the account, not the room.
  await createRoom(page, "E2E second library room");
  await page.getByRole("button", { name: "My furniture" }).click();
  const again = page.getByTestId("library-piece").filter({ hasText: "E2E walnut desk" });
  await expect(again).toBeVisible();

  await again.getByRole("button", { name: "Delete E2E walnut desk" }).click();
  await page.getByRole("button", { name: "Delete piece" }).click();
  await expect(page.getByTestId("library-piece").filter({ hasText: "E2E walnut desk" })).toHaveCount(0);
});
