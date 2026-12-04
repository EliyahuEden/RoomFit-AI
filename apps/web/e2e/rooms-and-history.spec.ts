import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom, openTab, outline, roomAction, showItem, typeInto } from "./helpers";

const card = (page: Page, name: string) =>
  page.locator(`[data-testid=room-card][data-name="${name}"]`);

const save = async (page: Page, version: number) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText(`Saved as version ${version}`);
};

const roomTab = (page: Page) =>
  page.getByRole("group", { name: "Edit" }).getByRole("button", { name: "Room" });

const floor = (page: Page) => page.getByTestId("room-floor");

test("rooms can be renamed, duplicated and deleted from the dashboard", async ({ page }) => {
  await createRoom(page, "E2E dashboard");
  await addMeasured(page, "Chair", "50", "50", "90");
  await save(page, 2);
  await page.getByRole("link", { name: "Rooms" }).click();

  await expect(card(page, "E2E dashboard")).toContainText("1 item");
  await roomAction(page, card(page, "E2E dashboard"), "E2E dashboard", "Rename");
  await page.getByLabel("Room name").fill("E2E renamed");
  await page.getByLabel("Room name").press("Enter");
  await expect(card(page, "E2E renamed")).toBeVisible();
  await expect(card(page, "E2E dashboard")).toHaveCount(0);

  await roomAction(page, card(page, "E2E renamed"), "E2E renamed", "Duplicate");
  await expect(card(page, "E2E renamed copy")).toContainText("1 item");

  await roomAction(page, card(page, "E2E renamed copy"), "E2E renamed copy", "Delete");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("E2E renamed copy");
  await dialog.getByRole("button", { name: "Delete room" }).click();
  await expect(card(page, "E2E renamed copy")).toHaveCount(0);
  await expect(card(page, "E2E renamed")).toBeVisible();

  // The original keeps its furniture; the copy was a separate room.
  await page.reload();
  await expect(card(page, "E2E renamed")).toContainText("1 item");
});

test("an earlier version can be viewed, then restored as a new version", async ({ page }) => {
  await createRoom(page, "E2E history");
  await addMeasured(page, "Shelf", "80", "30", "180");
  await save(page, 2);
  const first = await outline(page, "Shelf");
  await showItem(page, "Shelf");
  await typeInto(page, "Centre from left (cm)", "200");
  await save(page, 3);
  const second = await outline(page, "Shelf");
  expect(second).not.toBe(first);

  await openTab(page, "History");
  const rows = page.getByTestId("history-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Current");

  // Unsaved work blocks restoring, and is kept.
  await showItem(page, "Shelf");
  await typeInto(page, "Centre from left (cm)", "250");
  const mine = await outline(page, "Shelf");
  await openTab(page, "History");
  await rows.filter({ hasText: "Version 2" }).getByRole("button", { name: "View" }).click();
  const review = page.getByTestId("revision-review");
  await expect(review).toContainText("Save or undo your own changes first.");
  await expect(review.getByRole("button", { name: "Restore as a new version" })).toBeDisabled();
  await review.getByRole("button", { name: "Close" }).click();
  expect(await outline(page, "Shelf")).toBe(mine);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await outline(page, "Shelf")).toBe(second);

  await openTab(page, "History");
  await rows.filter({ hasText: "Version 2" }).getByRole("button", { name: "View" }).click();
  await expect(review).toContainText("Version 2");
  expect(await outline(page, "Shelf")).toBe(first);
  await expect(page.getByTestId("ghost")).toHaveCount(1);
  await expect(page.getByRole("note")).toContainText("Your room has not changed");
  await expect(page.getByTestId("save-state")).toHaveText("Previewing");

  await review.getByRole("button", { name: "Restore as a new version" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 4");
  expect(await outline(page, "Shelf")).toBe(first);
  await expect(review).toHaveCount(0);

  await page.reload();
  expect(await outline(page, "Shelf")).toBe(first);
  await openTab(page, "History");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Restored an earlier version");
});

test("room measurements can change, but never leave a door off its wall", async ({ page }) => {
  await createRoom(page, "E2E resize");
  await roomTab(page).click();
  await page.getByRole("button", { name: "Add door" }).click();
  const door = page.getByRole("form", { name: "New door" });
  await door.getByLabel("Wall", { exact: true }).selectOption("2");
  await door.getByLabel("From left end (cm)").fill("300");
  await door.getByLabel("Width (cm)").fill("90");
  await door.getByLabel("Height (cm)").fill("200");
  await door.getByRole("button", { name: "Save door" }).click();
  await page.getByLabel(/I’ve added every door/).check();
  await save(page, 2);

  await page.getByRole("button", { name: "Change measurements" }).click();
  const form = page.getByRole("form", { name: "Room measurements" });
  await form.getByLabel("Room width (cm)").fill("350");
  await expect(form).toContainText("Move or remove these first:");
  await expect(form.getByRole("button", { name: "Apply" })).toBeDisabled();

  await form.getByLabel("Room width (cm)").fill("500");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(floor(page)).toHaveAttribute("points", "0,0 5000,0 5000,3000 0,3000");
  await expect(page.getByTestId("plan-door")).toHaveCount(1);
  // New walls mean the doors and windows have to be confirmed again.
  await expect(page.getByLabel(/I’ve added every door/)).not.toBeChecked();

  // One undo step brings the old size back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(floor(page)).toHaveAttribute("points", "0,0 4000,0 4000,3000 0,3000");
  await page.getByRole("button", { name: "Redo" }).click();
  await save(page, 3);
  await page.reload();
  await expect(floor(page)).toHaveAttribute("points", "0,0 5000,0 5000,3000 0,3000");
});

test("the plan zooms and pans without moving anything", async ({ page }) => {
  await createRoom(page, "E2E pan zoom");
  await addMeasured(page, "Table", "100", "60", "75");
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  const table = await outline(page, "Table");
  const start = (await floor(page).boundingBox())!;

  await page.getByRole("button", { name: "Zoom in" }).click();
  const zoomed = (await floor(page).boundingBox())!;
  expect(zoomed.width).toBeGreaterThan(start.width * 1.1);

  // Dragging empty floor space pans the view.
  const svg = floor(page).locator("xpath=ancestor::*[local-name()='svg'][1]");
  const frame = (await svg.boundingBox())!;
  await page.mouse.move(frame.x + 12, frame.y + 12);
  await page.mouse.down();
  await page.mouse.move(frame.x + 92, frame.y + 52, { steps: 6 });
  await page.mouse.up();
  const panned = (await floor(page).boundingBox())!;
  expect(panned.x).toBeCloseTo(zoomed.x + 80, -1);

  await page.getByRole("button", { name: "Fit room to view" }).click();
  const fitted = (await floor(page).boundingBox())!;
  expect(fitted.width).toBeCloseTo(start.width, 0);
  expect(await outline(page, "Table")).toBe(table);
  await expect(page.getByTestId("save-state")).toHaveText("Unsaved changes");
});
