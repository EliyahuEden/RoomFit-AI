/**
 * The assistant screens against a local STUB of the model API. The web app, API,
 * SDK, database and engine are real; the "model" is a fixed script. This proves
 * the plumbing and the safeguards, not how a real model behaves.
 */
import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom, openTab, outline, planItem } from "./helpers";

const ORIGINAL = "0,0 800,0 800,300 0,300";
const MOVED = "1600,1850 2400,1850 2400,2150 1600,2150";

async function savedRoom(page: Page, name: string) {
  await createRoom(page, name);
  await addMeasured(page, "Shelf", "80", "30", "180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 2");
  await openTab(page, "Suggestions");
}

const panel = (page: Page) => page.getByTestId("assistant");

async function ask(page: Page, text: string) {
  await panel(page).getByLabel("What would you like to change?").fill(text);
  await panel(page).getByRole("button", { name: "Ask", exact: true }).click();
}

test("ask, review with reasons, and apply only on approval", async ({ page }) => {
  await savedRoom(page, "E2E assistant");
  await expect(panel(page)).toContainText("sent to an AI model");

  await ask(page, "Move the shelf out of the corner");

  await expect(panel(page)).toContainText("A suggestion is ready. Nothing has changed yet.");
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  // The script tried to delete furniture. There is no such tool.
  await panel(page).getByText(/^Steps \(4\)/).click();
  await expect(panel(page)).toContainText("Tried an unavailable action (refused)");
  await expect(panel(page)).toContainText(/4 model calls · estimated cost (under )?\$\d/);

  await panel(page).getByRole("button", { name: "Review it" }).click();
  const review = page.getByTestId("proposal-review");
  await expect(review).toContainText("Suggested by the assistant.");
  await expect(review).toContainText("Shelf: move its centre from 40, 15 cm to 200, 200 cm.");
  await expect(review.getByTestId("assistant-reason")).toHaveText(
    "Assistant’s reason (not verified): It frees up the corner.",
  );
  await expect(review.getByTestId("unresolved")).toContainText("Not checked: No door");
  expect(await outline(page, "Shelf")).toBe(MOVED);
  // Optional: set ROOMFIT_SCREENSHOT to a file path to look at this screen.
  if (process.env.ROOMFIT_SCREENSHOT) {
    await page.screenshot({ path: process.env.ROOMFIT_SCREENSHOT });
  }

  await page.getByRole("button", { name: "Apply to my room" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 3");
  await page.reload();
  expect(await outline(page, "Shelf")).toBe(MOVED);
});

test("a reply without a suggestion is shown as plain, unverified text", async ({ page }) => {
  await savedRoom(page, "E2E assistant reply");

  await ask(page, "Just reply");

  await expect(panel(page)).toContainText("not a fit check");
  // Model text is never turned into markup.
  await expect(panel(page)).toContainText("<b>not markup</b>");
  await expect(page.getByTestId("suggestion")).toHaveCount(0);
});

test("a model failure is explained and changes nothing", async ({ page }) => {
  await savedRoom(page, "E2E assistant failure");

  await ask(page, "Fail please");

  await expect(panel(page)).toContainText("The assistant service is busy.");
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 2");
});

test("a request can be cancelled while it is working", async ({ page }) => {
  await savedRoom(page, "E2E assistant cancel");
  await ask(page, "Slow please");

  await panel(page).getByRole("button", { name: "Cancel" }).click();

  await expect(panel(page)).toContainText("Cancelled. Nothing changed.", { timeout: 15_000 });
  await expect(page.getByTestId("suggestion")).toHaveCount(0);
});

test("unsaved changes block a request, and a locked item is saved", async ({ page }) => {
  await savedRoom(page, "E2E assistant locked");
  await planItem(page, "Shelf").focus();
  await page.getByLabel("Lock in place").check();
  await openTab(page, "Suggestions");

  await panel(page).getByLabel("What would you like to change?").fill("Move the shelf");
  await expect(panel(page)).toContainText("Save or undo your changes first.");
  await expect(panel(page).getByRole("button", { name: "Ask", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 3");
  await ask(page, "Move the shelf out of the corner");

  // The script goes on to move it; every attempt is refused, so nothing is suggested.
  await expect(panel(page)).toContainText("kept making invalid changes", { timeout: 15_000 });
  expect(await outline(page, "Shelf")).toBe(ORIGINAL);
});

test("no assistant controls exist when the server has none configured", async ({ page }) => {
  await page.route("**/api/v1/assistant", (route) =>
    route.fulfill({
      json: { enabled: false, model: null, runs_left_today: 0, max_request_chars: 1000 },
    }),
  );
  // The room name must not contain the word being searched for.
  await createRoom(page, "E2E nothing configured");
  await openTab(page, "Suggestions");

  await expect(page.getByRole("heading", { name: "Suggested changes" })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText(/assistant/i)).toHaveCount(0);
});
