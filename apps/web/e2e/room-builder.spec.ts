/**
 * Rooms of any shape: drawing one on the new-room page, and editing walls in the
 * studio. The brief's example is the first test: a 400 x 350 cm room with an
 * 80 x 60 cm niche in the top wall, and a wardrobe standing in it.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { addMeasured, createRoom, showItem, status, typeInto } from "./helpers";

// Scrolled into view first, as a person would: on the new-room page the drawing sits below the form.
const centre = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded();
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const wall = (page: Page, letter: string) =>
  page.locator(`[data-testid=builder-wall][data-wall="${letter}"]`);
const corners = (page: Page) => page.getByTestId("builder-corner");
const floorCorners = async (page: Page) =>
  ((await page.getByTestId("room-floor").getAttribute("points")) ?? "").trim().split(/\s+/).length;

test("draw the brief's room: a niche in the top wall, with a wardrobe in it", async ({ page }) => {
  await page.goto("/new");
  await page.getByLabel("Room name").fill("E2E niche");
  await page.getByLabel("Room width (cm)").fill("400");
  await page.getByLabel("Room depth (cm)").fill("350");
  await page.getByLabel("Ceiling height (cm)").fill("260");
  await page.getByRole("button", { name: "Custom shape" }).click();
  await expect(page.getByTestId("room-builder")).toBeVisible();
  await expect(corners(page)).toHaveCount(4);

  // Cut an 80 x 60 cm niche into the middle of the top wall.
  await page.getByRole("button", { name: "Add niche" }).click();
  await page.getByLabel("Niche width (cm)").fill("80");
  await page.getByLabel("Niche depth (cm)").fill("60");
  const top = await centre(wall(page, "A"));
  await page.mouse.click(top.x, top.y);
  await expect(corners(page)).toHaveCount(8);
  // Walls in order: the top wall's left part, the niche's sides and back, its right part.
  const lengths = await page.getByTestId("builder-wall").evaluateAll((lines) =>
    lines.map((line) => Number((line as SVGElement).dataset.length)));
  expect(lengths).toEqual([1600, 600, 800, 600, 1600, 3500, 4000, 3500]);

  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);
  expect(await floorCorners(page)).toBe(8);

  // A 78 cm wardrobe stands in the niche (its back against the niche's back wall).
  await addMeasured(page, "Wardrobe", "78", "60", "200");
  await showItem(page, "Wardrobe");
  await typeInto(page, "Centre from left (cm)", "200");
  await typeInto(page, "Centre from top (cm)", "30");
  await expect(status(page)).toContainText(/No conflicts/);
  // Half a metre to the left, it would stand in the niche's side wall.
  await typeInto(page, "Centre from left (cm)", "150");
  await expect(status(page)).not.toContainText(/No conflicts/);
  await typeInto(page, "Centre from left (cm)", "200");
  await expect(status(page)).toContainText(/No conflicts/);

  // The 3D view draws the same room.
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Plan", exact: true }).click();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Saved as version/)).toBeVisible();
  await page.reload();
  expect(await floorCorners(page)).toBe(8);
  await showItem(page, "Wardrobe");
  await expect(page.getByLabel("Centre from left (cm)")).toHaveValue("200");
});

test("edit walls in the studio: drag, type a length, add and remove a corner, undo", async ({ page }) => {
  await createRoom(page, "E2E walls");
  await page.getByRole("button", { name: "Room", exact: true }).click();
  await page.getByRole("button", { name: "Edit walls" }).click();
  await expect(page.getByTestId("room-builder")).toBeVisible();

  // Drag the right wall (B) inwards: the top wall gets shorter.
  const right = await centre(wall(page, "B"));
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(right.x - 40, right.y, { steps: 8 });
  await page.mouse.up();
  const shorter = Number(await wall(page, "A").getAttribute("data-length"));
  expect(shorter).toBeLessThan(4000);
  expect(shorter % 10).toBe(0);

  // Click a length to type it exactly.
  await page.locator('[data-testid=builder-length][data-wall="A"]').click();
  await page.getByLabel("Wall A length (cm)").fill("450");
  await page.getByRole("button", { name: "Set" }).click();
  await expect(wall(page, "A")).toHaveAttribute("data-length", "4500");
  await expect(wall(page, "C")).toHaveAttribute("data-length", "4500");

  // Double-click the bottom wall to add a corner, then pull it down into a point.
  const bottom = await centre(wall(page, "C"));
  await page.mouse.dblclick(bottom.x, bottom.y);
  await expect(corners(page)).toHaveCount(5);
  await expect(page.getByTestId("builder-notice")).toContainText("Corner added");
  const added = await centre(corners(page).nth(3));
  await page.mouse.move(added.x, added.y);
  await page.mouse.down();
  await page.mouse.move(added.x, added.y + 50, { steps: 8 });
  await page.mouse.up();
  expect(Number(await wall(page, "C").getAttribute("data-length"))).toBeGreaterThan(2250);

  // The dragged corner stays selected: Delete removes it again.
  await expect(page.getByTestId("builder-wall")).toHaveCount(5);
  await page.keyboard.press("Delete");
  await expect(corners(page)).toHaveCount(4);

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("room-builder")).toHaveCount(0);
  await expect(page.getByTestId("room-floor")).toHaveAttribute("points", /4500/);
  // The whole wall edit is one step in the studio's history.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("room-floor")).not.toHaveAttribute("points", /4500/);
});

test("walls and corners can be edited with the keyboard alone", async ({ page }) => {
  await page.goto("/new");
  await page.getByLabel("Room name").fill("E2E keyboard walls");
  await page.getByLabel("Room width (cm)").fill("400");
  await page.getByLabel("Room depth (cm)").fill("350");
  await page.getByLabel("Ceiling height (cm)").fill("260");
  await page.getByRole("button", { name: "Custom shape" }).click();
  await expect(corners(page)).toHaveCount(4);

  // Focus selects: wall A, the top wall, 4000 mm long.
  await wall(page, "A").focus();
  await expect(wall(page, "A")).toHaveAttribute("aria-pressed", "true");

  // Enter types its length.
  await page.keyboard.press("Enter");
  await page.getByLabel(/Wall A length/).fill("420");
  await page.getByLabel(/Wall A length/).press("Enter");
  await expect(wall(page, "A")).toHaveAttribute("data-length", "4200");

  // Arrow keys push the wall out; Shift for 100 mm.
  await wall(page, "B").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(wall(page, "A")).toHaveAttribute("data-length", "4300");

  // + adds a corner in the middle of the wall, and Delete removes it again.
  await wall(page, "A").focus();
  await page.keyboard.press("+");
  await expect(corners(page)).toHaveCount(5);
  await expect(corners(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  await corners(page).nth(1).focus();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  const bent = await page.getByTestId("builder-wall").evaluateAll((lines) => lines.length);
  expect(bent).toBe(5);
  await page.keyboard.press("Delete");
  await expect(corners(page)).toHaveCount(4);
});
