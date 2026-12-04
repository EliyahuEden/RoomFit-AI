/**
 * Reviewing suggested changes. With no AI yet, tests create suggestions through
 * the same API a signed-in client uses.
 */
import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom, openTab, outline, planItem, showItem, status, typeInto } from "./helpers";

type Operation = Record<string, unknown>;

/** A saved room with one shelf, and that shelf's id. */
async function savedRoom(page: Page, name: string) {
  await createRoom(page, name);
  await addMeasured(page, "Shelf", "80", "30", "180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  const projectId = page.url().split("/").pop()!;
  const project = await (await page.request.get(`/api/v1/projects/${projectId}`)).json();
  return { projectId, shelf: project.scene.items[0].id as string };
}

async function suggest(page: Page, projectId: string, title: string, operations: Operation[]) {
  const response = await page.request.post(`/api/v1/projects/${projectId}/proposals`, {
    // A browser sends this itself; the test client has to be told to.
    headers: { origin: new URL(page.url()).origin },
    data: { base_revision: 2, title, operations },
  });
  expect(response.status(), await response.text()).toBe(201);
  await openTab(page, "Suggestions");
  await page.getByRole("button", { name: "Refresh" }).click();
}

const move = (id: string, x: number, y: number): Operation => ({
  op: "move_item", item_id: id, x_mm: x, y_mm: y, rotation_deg: 0,
});

const card = (page: Page, title: string) =>
  page.getByTestId("suggestion").filter({ hasText: title });

const review = (page: Page) => page.getByTestId("proposal-review");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const ORIGINAL = "0,0 800,0 800,300 0,300";
const MOVED = "1600,1850 2400,1850 2400,2150 1600,2150";

test("preview, apply, undo: nothing changes until approved", async ({ page }) => {
  const { projectId, shelf } = await savedRoom(page, "E2E approve");
  await suggest(page, projectId, "Move the shelf", [move(shelf, 2000, 2000)]);
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);

  await card(page, "Move the shelf").getByRole("button", { name: "Review" }).click();

  await expect(review(page)).toContainText("Shelf: move its centre from 40, 15 cm to 200, 200 cm.");
  expect(await outline(page, "Shelf")).toBe(MOVED);
  await expect(page.getByTestId("ghost")).toHaveCount(1);
  await expect(page.getByRole("note")).toContainText("Your room has not changed");
  const during = await (await page.request.get(`/api/v1/projects/${projectId}`)).json();
  expect(during.revision).toBe(2);

  await button(page, "Close preview").click();
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  await expect(page.getByTestId("ghost")).toHaveCount(0);

  await card(page, "Move the shelf").getByRole("button", { name: "Review" }).click();
  await button(page, "Apply to my room").click();

  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  expect(await outline(page, "Shelf")).toBe(MOVED);
  await expect(card(page, "Move the shelf")).toContainText("Applied");
  await page.reload();
  expect(await outline(page, "Shelf")).toBe(MOVED);

  await openTab(page, "Suggestions");
  await card(page, "Move the shelf").getByRole("button", { name: "Undo this change" }).click();

  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 4");
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  await expect(card(page, "Move the shelf")).toContainText("Undone");
  await page.reload();
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
});

test("a preview cannot be edited by mouse, keys or shortcuts", async ({ page }) => {
  const { projectId, shelf } = await savedRoom(page, "E2E read only");
  await suggest(page, projectId, "Move it", [move(shelf, 2000, 2000)]);
  await card(page, "Move it").getByRole("button", { name: "Review" }).click();
  // Opening a preview fetches it; until it arrives the room is still editable.
  await expect(review(page)).toBeVisible();

  await planItem(page, "Shelf").focus();
  for (const key of ["ArrowRight", "r", "Delete", "Control+z", "Control+s"]) {
    await page.keyboard.press(key);
  }
  const box = (await planItem(page, "Shelf").locator("polygon").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y - 100, { steps: 8 });
  await page.mouse.up();

  expect(await outline(page, "Shelf")).toBe(MOVED);
  for (const name of ["Undo", "Redo", "m", "mm"]) {
    await expect(button(page, name)).toBeDisabled();
  }
  // Nothing of the preview can be saved: Save is not offered at all.
  await expect(button(page, "Save")).toHaveCount(0);
  // Asking for the furniture drawer during a preview still offers nothing to add.
  await page.getByRole("button", { name: "Furniture", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add to room" })).toBeHidden();
  await button(page, "Close preview").click();
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
});

test("remaining conflicts have to be accepted on purpose", async ({ page }) => {
  const { projectId, shelf } = await savedRoom(page, "E2E conflicts");
  await suggest(page, projectId, "Through the wall", [move(shelf, 200, 1500)]);
  await card(page, "Through the wall").getByRole("button", { name: "Review" }).click();

  await expect(review(page).getByTestId("introduced")).toContainText("outside the room");
  await expect(page.getByTestId("verdict-after")).toContainText("1 conflict");
  const apply = button(page, "Apply to my room");
  await expect(apply).toBeDisabled();

  await page.getByLabel(/Apply even though 1 conflict remains/).check();
  await apply.click();

  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  await expect(status(page)).toHaveText(/1 conflict/);
});

test("unsaved work blocks applying and survives the preview", async ({ page }) => {
  const { projectId, shelf } = await savedRoom(page, "E2E unsaved");
  await suggest(page, projectId, "Move later", [move(shelf, 2000, 2000)]);
  await showItem(page, "Shelf");
  await typeInto(page, "Centre from left (cm)", "120");
  const mine = await outline(page, "Shelf");

  await openTab(page, "Suggestions");
  await card(page, "Move later").getByRole("button", { name: "Review" }).click();

  await expect(review(page)).toContainText("Save or undo your own changes first.");
  await expect(button(page, "Apply to my room")).toBeDisabled();
  await button(page, "Close preview").click();
  expect(await outline(page, "Shelf")).toBe(mine);
  await expect(page.getByTestId("save-state")).toHaveText("Unsaved changes");

  // Saving makes the suggestion out of date.
  await button(page, "Save").click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  await expect(card(page, "Move later")).toContainText("Out of date");
  await expect(card(page, "Move later").getByRole("button", { name: "Review" })).toHaveCount(0);
});

test("a rejected suggestion stays rejected and changes nothing", async ({ page }) => {
  const { projectId, shelf } = await savedRoom(page, "E2E reject");
  await suggest(page, projectId, "No thanks", [move(shelf, 2000, 2000)]);
  await card(page, "No thanks").getByRole("button", { name: "Review" }).click();

  await button(page, "Reject").click();

  await expect(card(page, "No thanks")).toContainText("Rejected");
  await expect(review(page)).toHaveCount(0);
  await page.reload();
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  await openTab(page, "Suggestions");
  await expect(card(page, "No thanks")).toContainText("Rejected");
});

test("if the room changed elsewhere, applying is refused and says so", async ({
  page,
  context,
}) => {
  const { projectId, shelf } = await savedRoom(page, "E2E changed elsewhere");
  await suggest(page, projectId, "Too late", [move(shelf, 2000, 2000)]);
  await card(page, "Too late").getByRole("button", { name: "Review" }).click();

  const other = await context.newPage();
  await other.goto(page.url());
  await addMeasured(other, "From the other tab", "50", "50", "50");
  await button(other, "Save").click();
  await expect(other.getByTestId("save-state")).toHaveText("Saved as version 3");

  await button(page, "Apply to my room").click();

  await expect(review(page).getByRole("alert")).toContainText("Nothing was changed.");
  const stored = await (await page.request.get(`/api/v1/projects/${projectId}`)).json();
  expect(stored.revision).toBe(3);
  expect(stored.scene.items).toHaveLength(2);
});

test("opening a preview brings the review into view", async ({ page }) => {
  // A short window, so the suggestion sits below the fold of the side panel.
  await page.setViewportSize({ width: 1440, height: 520 });
  const { projectId, shelf } = await savedRoom(page, "E2E scroll");
  await suggest(page, projectId, "Far down", [move(shelf, 2000, 2000)]);
  const start = card(page, "Far down").getByRole("button", { name: "Review" });
  await start.scrollIntoViewIfNeeded();

  await start.click();

  const heading = review(page).getByRole("heading", { name: "Far down" });
  await expect(heading).toBeInViewport();
  // Keyboard and screen-reader users land at the start of the review.
  await expect(heading).toBeFocused();
});
