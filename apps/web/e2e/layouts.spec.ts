/**
 * Layout options from the deterministic generator: no AI, no stub, the real
 * API and engine.
 */
import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom, openTab, outline } from "./helpers";

async function furnishedRoom(page: Page, name: string) {
  await createRoom(page, name);
  await addMeasured(page, "Bed", "140", "200", "50");
  await addMeasured(page, "Desk", "120", "60", "75");
  await addMeasured(page, "Shelf", "80", "30", "180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await openTab(page, "Suggestions");
}

const comparison = (page: Page) => page.getByTestId("layout-comparison");
const options = (page: Page) => page.getByTestId("layout-option");

test("compare layouts, preview one, then apply it only on approval", async ({ page }) => {
  await furnishedRoom(page, "E2E layouts");
  const before = {
    bed: await outline(page, "Bed"),
    desk: await outline(page, "Desk"),
    shelf: await outline(page, "Shelf"),
  };
  const panel = page.getByTestId("layout-panel");
  await expect(panel).toContainText("Moves 3 pieces");

  await panel.getByRole("button", { name: "Show layout options" }).click();

  await expect(comparison(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("layout-outcome")).toContainText("with no conflicts");
  const count = await options(page).count();
  expect(count).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < count; i += 1) {
    await expect(options(page).nth(i)).toContainText("No conflicts");
    await expect(options(page).nth(i)).toContainText("Largest clear floor");
  }
  await expect(page.getByRole("note")).toContainText("Your room has not changed");

  // Previewing draws the option on the plan, with outlines where things are now.
  await page.getByRole("button", { name: "Preview option A" }).click();
  const review = page.getByTestId("layout-option-review");
  await expect(review).toBeVisible();
  await expect(page.getByTestId("ghost").first()).toBeVisible();
  const previewed = await outline(page, "Bed");

  // Back to the list, then forward again: still nothing saved.
  await review.getByRole("button", { name: "Back to options" }).click();
  await expect(comparison(page)).toBeVisible();
  await page.getByRole("button", { name: "Preview option A" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Previewing");

  await review.getByRole("button", { name: "Review and apply option A" }).click();
  const proposal = page.getByTestId("proposal-review");
  await expect(proposal.getByRole("heading", { name: "Layout option A" })).toBeVisible();
  await expect(proposal.getByTestId("design-changes")).toContainText("out of 100");
  // Before shows the room as it is; After the suggestion.
  await proposal.getByRole("button", { name: "Before", exact: true }).click();
  expect(await outline(page, "Bed")).toBe(before.bed);
  await proposal.getByRole("button", { name: "After", exact: true }).click();
  expect(await outline(page, "Bed")).toBe(previewed);
  const apply = page.getByRole("button", { name: "Apply to my room", exact: true });
  if (await proposal.getByTestId("disruptive").isVisible()) {
    // Three or more of the user's pieces move: applying needs a deliberate yes.
    await expect(apply).toBeDisabled();
    await proposal.getByTestId("accept-disruptive").check();
  }
  await apply.click();

  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  expect(await outline(page, "Bed")).toBe(previewed);
  await page.reload();
  expect(await outline(page, "Bed")).toBe(previewed);

  // It is an ordinary suggestion, so it can be undone.
  await openTab(page, "Suggestions");
  await page
    .getByTestId("suggestion")
    .filter({ hasText: "Layout option A" })
    .getByRole("button", { name: "Undo this change" })
    .click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 4");
  expect(await outline(page, "Bed")).toBe(before.bed);
  expect(await outline(page, "Desk")).toBe(before.desk);
  expect(await outline(page, "Shelf")).toBe(before.shelf);
});

test("unsaved work blocks asking for layouts", async ({ page }) => {
  await furnishedRoom(page, "E2E layouts unsaved");
  await addMeasured(page, "Chair", "50", "50", "90");
  await openTab(page, "Suggestions");
  const panel = page.getByTestId("layout-panel");
  await expect(panel).toContainText("Save or undo your changes first.");
  await expect(panel.getByRole("button", { name: "Show layout options" })).toBeDisabled();
});

test("a room where nothing can work says why, and offers nothing", async ({ page }) => {
  await createRoom(page, "E2E layouts impossible");
  // Taller than the 260 cm ceiling, wherever it stands.
  await addMeasured(page, "Tall cupboard", "100", "50", "270");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await openTab(page, "Suggestions");

  await page.getByRole("button", { name: "Show layout options" }).click();

  await expect(page.getByTestId("layout-outcome")).toHaveText(
    "No layout can work in this room as it is.",
  );
  await expect(page.getByTestId("layout-reasons")).toContainText("taller than the ceiling");
  await expect(options(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Back to my room" }).click();
  await expect(comparison(page)).toHaveCount(0);
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
});
