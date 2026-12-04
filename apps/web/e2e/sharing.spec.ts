/**
 * Read-only links and the printable plan. The visitor uses a separate browser
 * context with no sign-in, as someone receiving the link would.
 */
import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom } from "./helpers";

async function savedRoom(page: Page, name: string) {
  await createRoom(page, name);
  await addMeasured(page, "Bed", "140", "200", "50");
  await addMeasured(page, "Desk", "120", "60", "75");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
}

async function makeLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Share" }).click();
  const panel = page.getByRole("region", { name: "Share this room" });
  await panel.getByRole("button", { name: "Make link" }).click();
  const field = panel.getByTestId("new-share-link").getByRole("textbox");
  await expect(field).toHaveValue(/\/shared\/[A-Za-z0-9_-]{40,}$/);
  return field.inputValue();
}

test("a visitor sees the shared version only, until the link is turned off", async ({ page, browser }) => {
  await savedRoom(page, "E2E shared room");
  const url = await makeLink(page);
  const panel = page.getByRole("region", { name: "Share this room" });
  await expect(panel.getByTestId("share-links").getByRole("listitem")).toHaveCount(1);
  await expect(panel.getByTestId("share-links")).toContainText("Version 2");

  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await visitor.newPage();
  await guest.goto(url);
  await expect(guest.getByRole("heading", { name: "E2E shared room" })).toBeVisible();
  await expect(guest.getByText("Shared, read-only")).toBeVisible();
  await expect(guest.getByTestId("sheet-item")).toHaveCount(2);
  await expect(guest.getByTestId("sheet-plan")).toBeVisible();
  // Nothing to edit, and nothing about the owner.
  await expect(guest.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(guest.getByText("ana@example.test")).toHaveCount(0);
  await guest.getByRole("button", { name: "View in 3D" }).click();
  await expect(guest.getByRole("img", { name: /3D view of the room/ })).toBeVisible();

  // A later save does not change what the link shows.
  await page.keyboard.press("Escape");
  await addMeasured(page, "Shelf", "80", "30", "180");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 3");
  await guest.reload();
  await expect(guest.getByTestId("sheet-item")).toHaveCount(2);

  await page.getByRole("button", { name: "Share" }).click();
  await panel.getByRole("button", { name: "Turn off" }).click();
  await expect(panel.getByText("None.")).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Link not working" })).toBeVisible();
  await visitor.close();
});

test("unsaved changes are never shared, and the panel says so", async ({ page }) => {
  await savedRoom(page, "E2E share unsaved");
  await addMeasured(page, "Chair", "50", "50", "90");
  await page.getByRole("button", { name: "Share" }).click();
  const panel = page.getByRole("region", { name: "Share this room" });
  await expect(panel).toContainText("You have unsaved changes.");
  await expect(panel).toContainText("version 2");
});

test("a link that never existed explains itself", async ({ page }) => {
  await page.goto("/shared/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByRole("heading", { name: "Link not working" })).toBeVisible();
});

test("the printable plan shows the saved version, without the app around it", async ({ page }) => {
  await savedRoom(page, "E2E print");
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("link", { name: "Printable plan of version 2" }).click();
  await expect(page.getByRole("heading", { name: "E2E print" })).toBeVisible();
  await expect(page.getByTestId("sheet-item")).toHaveCount(2);
  await expect(page.getByText("Version 2")).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to the room" })).toBeHidden();
  await expect(page.getByTestId("sheet-plan")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
});
