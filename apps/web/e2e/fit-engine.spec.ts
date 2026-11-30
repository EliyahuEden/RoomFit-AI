import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom, planItem, status, typeInto } from "./helpers";

const roomTab = (page: Page) =>
  page.getByRole("group", { name: "Edit" }).getByRole("button", { name: "Room" });

const furnitureTab = (page: Page) =>
  page.getByRole("group", { name: "Edit" }).getByRole("button", { name: "Furniture" });

const confirmFeatures = (page: Page) => page.getByLabel(/I’ve added every door/);

const issues = (page: Page) => page.getByTestId("issue-list");

type DoorSpec = { wall?: string; from: string; width?: string; hingeAt?: string };

async function addDoor(page: Page, { wall = "2", from, width = "90", hingeAt }: DoorSpec) {
  await roomTab(page).click();
  await page.getByRole("button", { name: "Add door" }).click();
  const form = page.getByRole("form", { name: "New door" });
  // Wall 2 is the bottom wall of a rectangle.
  await form.getByLabel("Wall", { exact: true }).selectOption(wall);
  await form.getByLabel("From left end (cm)").fill(from);
  await form.getByLabel("Width (cm)").fill(width);
  await form.getByLabel("Height (cm)").fill("200");
  if (hingeAt) await form.getByLabel("Hinge at").selectOption({ label: hingeAt });
  await form.getByRole("button", { name: "Save door" }).click();
}

async function place(page: Page, name: string, fromLeft: string, fromTop: string) {
  await planItem(page, name).focus();
  await typeInto(page, "Centre from left (cm)", fromLeft);
  await typeInto(page, "Centre from top (cm)", fromTop);
}

test("a layout passes all checks only after every input is in, and it persists", async ({
  page,
}) => {
  await createRoom(page, "E2E passes");
  await addMeasured(page, "Bed", "140", "200", "50");
  await planItem(page, "Bed").focus();
  await page.getByRole("button", { name: "Add access space" }).click();
  await page.getByLabel("Side 1").selectOption({ label: "Left or right side" });
  await expect(status(page)).toHaveText(/No conflicts · partly checked/);
  await expect(page.getByTestId("skipped-checks")).toContainText("No door has been added.");

  await addDoor(page, { from: "290", hingeAt: "The right end" });
  await expect(page.getByTestId("plan-door")).toHaveCount(1);
  // Still not complete: the user has not said the list of features is complete.
  await expect(status(page)).toHaveText(/No conflicts · partly checked/);

  await confirmFeatures(page).check();
  await expect(status(page)).toHaveText(/Passed all checks/);
  await expect(page.getByTestId("skipped-checks")).toHaveCount(0);

  await page.getByRole("button", { name: "Add window" }).click();
  const window = page.getByRole("form", { name: "New window" });
  await window.getByLabel("From left end (cm)").fill("200");
  await window.getByLabel("Width (cm)").fill("120");
  await window.getByLabel("Height (cm)", { exact: true }).fill("120");
  await window.getByLabel("Sill height (cm)").fill("90");
  await window.getByRole("button", { name: "Save window" }).click();
  await expect(page.getByTestId("plan-window")).toHaveCount(1);
  await expect(status(page)).toHaveText(/Passed all checks/);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 2");
  await page.reload();
  await expect(status(page)).toHaveText(/Passed all checks/);
  await expect(page.getByTestId("plan-door")).toHaveCount(1);
  await expect(page.getByTestId("plan-window")).toHaveCount(1);
  await roomTab(page).click();
  await expect(confirmFeatures(page)).toBeChecked();
});

test("furniture in a door swing is reported with the angle, then cleared", async ({ page }) => {
  await createRoom(page, "E2E door swing");
  await addDoor(page, { from: "0" });
  await furnitureTab(page).click();
  await addMeasured(page, "Chest", "40", "40", "50");
  await place(page, "Chest", "50", "230");

  await expect(issues(page)).toContainText("Chest stops Door 1 at about 35° of 90°.");
  await expect(page.getByTestId("plan-door")).toHaveAttribute("data-conflict", "true");
  await expect(planItem(page, "Chest")).toHaveAttribute("data-conflict", "true");

  await place(page, "Chest", "300", "50");
  await expect(status(page)).toHaveText(/No conflicts/);
  await expect(page.getByTestId("plan-door")).toHaveAttribute("data-conflict", "false");
});

test("blocked access and walking routes are explained with measurements", async ({ page }) => {
  await createRoom(page, "E2E access");
  await addMeasured(page, "Wardrobe", "120", "60", "210");
  await place(page, "Wardrobe", "60", "30");
  await page.getByRole("button", { name: "Add access space" }).click();
  await expect(page.getByTestId("access-zone")).toHaveCount(1);
  await expect(status(page)).toHaveText(/No conflicts/);

  await roomTab(page).click();
  await page.getByRole("button", { name: "Add obstacle" }).click();
  const form = page.getByRole("form", { name: "New obstacle" });
  await form.getByLabel("Width (cm)").fill("100");
  await form.getByLabel("Depth (cm)").fill("10");
  await form.getByLabel("Height (cm)").fill("60");
  await form.getByLabel("Left edge from left (cm)").fill("10");
  await form.getByLabel("Top edge from top (cm)").fill("110");
  await form.getByRole("button", { name: "Save obstacle" }).click();

  await expect(issues(page)).toContainText(
    "Wardrobe needs 600 mm clear in front. Only 500 mm is free (limited by Radiator 1).",
  );
  await expect(page.getByTestId("plan-obstacle")).toHaveAttribute("data-conflict", "true");

  // Undo removes the obstacle as one step.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("plan-obstacle")).toHaveCount(0);
  await expect(status(page)).toHaveText(/No conflicts/);

  // A chest right inside a door blocks the way in.
  await addDoor(page, { from: "250", hingeAt: "The right end" });
  await furnitureTab(page).click();
  await addMeasured(page, "Chest", "100", "40", "80");
  await place(page, "Chest", "300", "270");
  await expect(issues(page)).toContainText("There is no 600 mm space to walk in through Door 1.");
});

test("an opening that cannot exist is explained and not applied", async ({ page }) => {
  await createRoom(page, "E2E bad opening");
  await addDoor(page, { from: "350" });

  const form = page.getByRole("form", { name: "New door" });
  await expect(form.getByRole("alert")).toContainText("does not fit on that wall");
  await expect(page.getByTestId("plan-door")).toHaveCount(0);

  await form.getByLabel("From left end (cm)").fill("100");
  await form.getByRole("button", { name: "Save door" }).click();
  await page.getByText("Door 1", { exact: false }).first().click();
  const details = page.locator("details").filter({ hasText: "Remove Door 1" });
  await details.getByLabel("From left end (cm)").fill("390");
  await details.getByLabel("From left end (cm)").press("Enter");
  await expect(details.getByRole("alert")).toContainText("Not applied.");
  await expect(details.getByLabel("From left end (cm)")).toHaveValue("100");
});

test("a tight fit is flagged for re-measuring", async ({ page }) => {
  await createRoom(page, "E2E tight");
  await addMeasured(page, "Bench", "399.5", "40", "45");

  await expect(issues(page)).toContainText("Bench has only 5 mm of spare room side to side.");
});
