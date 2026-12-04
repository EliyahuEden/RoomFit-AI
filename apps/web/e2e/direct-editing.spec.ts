/**
 * Direct manipulation: turning, resizing, locking and moving things with the
 * pointer on the plan and in 3D, and placing doors and windows by dragging.
 * Every gesture must be one undo step and must save like any other edit.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { addMeasured, createRoom, outline, planItem, showItem, typeInto } from "./helpers";

const centre = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

async function deskRoom(page: Page, name: string) {
  await createRoom(page, name);
  await addMeasured(page, "Desk", "120", "60", "75");
  await showItem(page, "Desk");
  await typeInto(page, "Centre from left (cm)", "200");
  await typeInto(page, "Centre from top (cm)", "150");
}

test("turn and resize with handles on the plan, each one undo step", async ({ page }) => {
  await deskRoom(page, "E2E handles");
  const rotation = page.getByLabel("Rotation (degrees)");
  const desk = planItem(page, "Desk");
  await desk.click();
  await expect(page.getByTestId("rotate-handle")).toBeVisible();

  // Pulling the round handle to the right turns the desk's front to face right.
  const middle = await centre(desk.locator("polygon"));
  await drag(page, await centre(page.getByTestId("rotate-handle")), { x: middle.x + 160, y: middle.y + 4 });
  await expect(rotation).toHaveValue("270");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rotation).toHaveValue("0");

  // The right-hand square widens it while the left edge stays put.
  const before = await outline(page, "Desk");
  const left = before!.split(" ")[0];
  const handle = await centre(page.getByTestId("resize-right"));
  await drag(page, handle, { x: handle.x + 40, y: handle.y });
  await expect(page.getByLabel("Width (cm)").first()).not.toHaveValue("120");
  const after = await outline(page, "Desk");
  expect(after!.split(" ")[0]).toBe(left);
  // A size drawn by hand is not a measured one.
  await expect(desk.locator("polygon")).toHaveAttribute("stroke-dasharray", "6 4");
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await outline(page, "Desk")).toBe(before);
});

test("a locked piece can't be dragged until it's unlocked", async ({ page }) => {
  await deskRoom(page, "E2E lock");
  const desk = planItem(page, "Desk");
  await desk.click();
  await page.keyboard.press("l");
  await expect(desk).toHaveAttribute("data-locked", "true");
  await expect(page.getByTestId("lock-badge")).toBeVisible();
  await expect(page.getByTestId("rotate-handle")).toHaveCount(0);

  const before = await outline(page, "Desk");
  const start = await centre(desk.locator("polygon"));
  await drag(page, start, { x: start.x + 80, y: start.y + 60 });
  expect(await outline(page, "Desk")).toBe(before);
  await expect(page.getByTestId("plan-notice")).toContainText("locked in place");

  await page.getByTestId("lock-badge").click();
  await expect(desk).toHaveAttribute("data-locked", "false");
  await drag(page, start, { x: start.x + 80, y: start.y + 60 });
  expect(await outline(page, "Desk")).not.toBe(before);
});

test("drag doors and windows onto walls, slide them, and refuse bad spots", async ({ page }) => {
  await createRoom(page, "E2E openings");
  await page.getByRole("button", { name: "Room", exact: true }).click();
  const floor = page.getByTestId("room-floor");
  const box = (await floor.boundingBox())!;

  // Drag a window from the palette onto the top wall.
  const plan = page.locator("svg.plan");
  const planBox = (await plan.boundingBox())!;
  await page.getByTestId("palette-window").dragTo(plan, {
    targetPosition: { x: box.x - planBox.x + box.width / 2, y: box.y - planBox.y + 2 },
  });
  const windowHit = page.locator('[data-testid=opening-hit][data-name="Window 1"]');
  await expect(windowHit).toHaveAttribute("data-wall", "A");
  // Centred where it was dropped (the middle of a 4 m wall, minus half its 1.2 m width).
  const dropped = Number(await windowHit.getAttribute("data-offset"));
  expect(Math.abs(dropped - 1400)).toBeLessThanOrEqual(50);
  expect(dropped % 10).toBe(0);
  await expect(page.getByTestId("opening-toolbar")).toContainText("Typical size");

  // Slide it towards the right end of the wall.
  const at = await centre(windowHit);
  await drag(page, at, { x: at.x + box.width * 0.2, y: at.y });
  const slid = Number(await windowHit.getAttribute("data-offset"));
  expect(slid).toBeGreaterThan(dropped + 300);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(windowHit).toHaveAttribute("data-offset", String(dropped));

  // A door can't be placed over the window: it is refused with the reason.
  await page.getByTestId("palette-door").click();
  await page.mouse.click(box.x + box.width / 2, box.y + 2);
  await expect(page.getByTestId("plan-notice")).toContainText("overlaps Window 1");
  await expect(page.locator('[data-testid=opening-hit][data-name="Door 1"]')).toHaveCount(0);

  // Clicked onto the bottom wall instead, it lands.
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height - 2);
  const doorHit = page.locator('[data-testid=opening-hit][data-name="Door 1"]');
  await expect(doorHit).toHaveAttribute("data-wall", "C");

  // Dragging the door onto the window's wall, over the window, puts it back.
  const door = await centre(doorHit);
  const target = await centre(windowHit);
  await drag(page, door, target);
  await expect(page.getByTestId("plan-notice")).toContainText("Put back");
  await expect(doorHit).toHaveAttribute("data-wall", "C");

  // The end handle widens it.
  const doorAt = await centre(doorHit);
  await page.mouse.click(doorAt.x, doorAt.y);
  const end = await centre(page.getByTestId("opening-end-far"));
  await drag(page, end, { x: end.x + 20, y: end.y });
  expect(Number(await doorHit.getAttribute("data-width"))).toBeGreaterThan(800);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Saved as version/)).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-testid=opening-hit][data-name="Window 1"]')).toHaveAttribute("data-wall", "A");
  await expect(page.locator('[data-testid=opening-hit][data-name="Door 1"]')).toHaveAttribute("data-wall", "C");
});

test("move and turn the selected piece with handles in 3D", async ({ page }) => {
  await deskRoom(page, "E2E 3D handles");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.locator("canvas");
  await expect(canvas).toHaveAttribute("data-move-handle", /\d+,\d+/);
  const frame = (await canvas.boundingBox())!;
  const point = async (name: string) => {
    const [x, y] = (await canvas.getAttribute(name))!.split(",").map(Number);
    return { x: frame.x + x!, y: frame.y + y! };
  };

  const left = page.getByLabel("Centre from left (cm)");
  await expect(left).toHaveValue("200");
  const arrow = await point("data-move-handle");
  await drag(page, arrow, { x: arrow.x + 90, y: arrow.y });
  await expect(left).not.toHaveValue("200");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(left).toHaveValue("200");

  await page.getByRole("button", { name: "Turn", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-turn-handle", /\d+,\d+/);
  const ring = await point("data-turn-handle");
  await drag(page, ring, { x: ring.x + 120, y: ring.y - 30 });
  await expect(page.getByLabel("Rotation (degrees)")).not.toHaveValue("0");
  const turned = Number(await page.getByLabel("Rotation (degrees)").inputValue());
  expect(turned % 15).toBe(0); // snapped to 15° steps
});
