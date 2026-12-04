import { expect, test } from "@playwright/test";

import {
  addMeasured,
  createRoom,
  NO_COLLISIONS,
  openTab,
  outline,
  planItem,
  showItem,
  status,
  typeInto,
} from "./helpers";

test("measure, furnish, collide, fix, undo, save and reload", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => message.type() === "error" && consoleErrors.push(message.text()));
  page.on("response", (r) => r.status() >= 400 && consoleErrors.push(`${r.status()} ${r.url()}`));

  await createRoom(page, "E2E bedroom");
  await addMeasured(page, "Bed", "140", "200", "50");
  await addMeasured(page, "Desk", "120", "60", "75");
  await expect(status(page)).toHaveText(NO_COLLISIONS);

  // Exact positions: bed flush in the top-left corner, desk well clear of it.
  await showItem(page, "Bed");
  await typeInto(page, "Centre from left (cm)", "70");
  await typeInto(page, "Centre from top (cm)", "100");
  await showItem(page, "Desk");
  await typeInto(page, "Centre from left (cm)", "300");
  await typeInto(page, "Centre from top (cm)", "30");
  await expect(status(page)).toHaveText(NO_COLLISIONS);
  expect(await outline(page, "Desk")).toBe("2400,0 3600,0 3600,600 2400,600");

  // Centre at 190 cm puts the desk's left edge at 130 cm; the bed ends at 140 cm.
  await typeInto(page, "Centre from left (cm)", "190");
  await expect(status(page)).toHaveText(/1 conflict/);
  await expect(page.getByTestId("issue-list")).toContainText("overlap by about 100 mm");
  await expect(planItem(page, "Bed")).toHaveAttribute("data-conflict", "true");
  await expect(planItem(page, "Desk")).toHaveAttribute("data-conflict", "true");
  await expect(page.getByTestId("conflict-region")).toHaveCount(1);

  // Drag the desk away with the mouse.
  const before = await outline(page, "Desk");
  const box = (await planItem(page, "Desk").locator("polygon").boundingBox())!;
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y + 120, { steps: 12 });
  await page.mouse.up();
  await expect(status(page)).toHaveText(NO_COLLISIONS);
  const dropped = await outline(page, "Desk");
  expect(dropped).not.toBe(before);

  // The whole drag is one undo step.
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await outline(page, "Desk")).toBe(before);
  await expect(status(page)).toHaveText(/1 conflict/);
  await page.getByRole("button", { name: "Redo" }).click();
  expect(await outline(page, "Desk")).toBe(dropped);

  const bedOutline = await outline(page, "Bed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");

  await page.reload();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  // On a wide screen the 3D view opens by itself, without a click.
  await expect(page.locator("canvas")).toBeVisible({ timeout: 5_000 });
  expect(await outline(page, "Desk")).toBe(dropped);
  expect(await outline(page, "Bed")).toBe(bedOutline);
  await expect(status(page)).toHaveText(NO_COLLISIONS);
  expect(consoleErrors).toEqual([]);
});

test("the 3D view renders and follows the same scene", async ({ page }) => {
  await createRoom(page, "E2E three dee");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();

  const settled = async () => {
    // Canvas pictures include whatever floats over it, so nothing may be hovered.
    await page.mouse.move(0, 0);
    let last = await canvas.screenshot();
    await expect(async () => {
      await page.waitForTimeout(300);
      const next = await canvas.screenshot();
      const same = next.equals(last);
      last = next;
      expect(same).toBe(true);
    }).toPass({ timeout: 15_000 });
    return last;
  };

  const empty = await settled();
  await addMeasured(page, "Wardrobe", "120", "60", "210");
  const furnished = await settled();
  expect(furnished.equals(empty)).toBe(false);

  await page.getByRole("button", { name: "Undo" }).click();
  expect((await settled()).equals(empty)).toBe(true);
});

test("keyboard editing moves and rotates an item", async ({ page }) => {
  await createRoom(page, "E2E keyboard");
  await addMeasured(page, "Shelf", "100", "40", "180");
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await planItem(page, "Shelf").focus();
  expect(await outline(page, "Shelf")).toBe("0,0 1000,0 1000,400 0,400");

  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowDown");
  expect(await outline(page, "Shelf")).toBe("100,10 1100,10 1100,410 100,410");

  await page.keyboard.press("r");
  expect(await outline(page, "Shelf")).toBe("800,-290 800,710 400,710 400,-290");
  await expect(status(page)).toHaveText(/1 conflict/);
  await expect(page.getByTestId("issue-list")).toContainText("290 mm outside the room");
});

test("a click selects without moving anything", async ({ page }) => {
  await createRoom(page, "E2E click");
  await addMeasured(page, "Table", "83", "61", "75");
  const before = await outline(page, "Table");
  await planItem(page, "Table").locator("polygon").click();
  expect(await outline(page, "Table")).toBe(before);
});

test("catalog sizes are labelled until confirmed", async ({ page }) => {
  await createRoom(page, "E2E template");
  await page.locator('[data-family="four-leg-desk"]').click();
  await page.getByRole("button", { name: "Add four-leg desk to room" }).click();
  await expect(page.getByTestId("issue-list")).toContainText("unconfirmed sizes");

  await openTab(page, "Item");
  await page.getByRole("button", { name: "I measured these sizes" }).click();

  await expect(page.getByTestId("issue-list")).toHaveCount(0);
  // Even with nothing flagged, the app must not claim the layout fits.
  await expect(status(page)).toHaveText(NO_COLLISIONS);
});

test("when the check cannot run, no old result is shown as current", async ({ page }) => {
  await createRoom(page, "E2E offline check");
  await page.route("**/api/v1/validate", (route) => route.abort());
  await addMeasured(page, "Bed", "140", "200", "50");
  await expect(status(page)).toHaveText(/Can’t check right now/);

  await page.unroute("**/api/v1/validate");
  await openTab(page, "Fit");
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(status(page)).toHaveText(NO_COLLISIONS);
});

test("a stale save is refused and overwrites nothing", async ({ page, context }) => {
  await createRoom(page, "E2E two tabs");
  const other = await context.newPage();
  await other.goto(page.url());

  await addMeasured(page, "First", "100", "50", "50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");

  await addMeasured(other, "Second", "100", "50", "50");
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect(other.getByRole("alert").filter({ hasText: "saved somewhere else" })).toBeVisible();
  await expect(other.getByTestId("save-state")).toHaveText("Unsaved changes");

  other.on("dialog", (dialog) => void dialog.accept());
  await other.getByRole("button", { name: "Load the saved version" }).click();
  await expect(planItem(other, "First")).toBeVisible();
  await expect(planItem(other, "Second")).toHaveCount(0);
});

test("invalid room measurements are explained and nothing is created", async ({ page }) => {
  await page.goto("/new");
  await page.getByLabel("Room name").fill("E2E invalid");
  await page.getByLabel("Room width (cm)").fill("10");
  await page.getByRole("button", { name: "Create room" }).click();

  await expect(page.getByText("Use 30 to 10000 cm.")).toBeVisible();
  await expect(page.getByText("Enter a measurement.").first()).toBeVisible();
  await expect(page).toHaveURL("/new");
  await page.goto("/");
  await expect(page.locator('[data-testid=room-card][data-name="E2E invalid"]')).toHaveCount(0);
});

test("Ctrl+S saves a measurement that is still being typed", async ({ page }) => {
  await createRoom(page, "E2E shortcut");
  await addMeasured(page, "Box", "100", "50", "50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");

  await showItem(page, "Box");
  await page.getByLabel("Centre from left (cm)").fill("250");
  await page.keyboard.press("Control+s");

  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  await page.reload();
  await expect(planItem(page, "Box")).toBeVisible();
  expect(await outline(page, "Box")).toContain("2000,0 3000,0");
});
