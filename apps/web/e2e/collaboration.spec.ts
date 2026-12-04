/**
 * Inviting someone into a room: a viewer looks and comments, an editor changes
 * it, and removing them ends it. Ben uses a separate browser, as he would.
 */
import { expect, test } from "@playwright/test";

import { BEN, completeProviderLogin } from "./accounts";
import { addMeasured, createRoom, openTab } from "./helpers";

test("an invited viewer comments, becomes an editor, and loses access when removed", async ({ page, browser }) => {
  await createRoom(page, "E2E shared with Ben");
  await addMeasured(page, "Desk", "120", "60", "75");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  const room = page.url();

  await page.getByRole("button", { name: "Share" }).click();
  const panel = page.getByRole("region", { name: "Share this room" });
  await panel.getByLabel("Invite as").selectOption("viewer");
  await panel.getByRole("button", { name: "Make invitation" }).click();
  const link = await panel.getByRole("textbox", { name: "Invitation link" }).inputValue();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{40,}$/);
  await page.keyboard.press("Escape");

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const ben = await context.newPage();
  await ben.goto(link);
  await ben.getByRole("link", { name: "Sign in" }).first().click();
  await completeProviderLogin(ben, BEN);
  await expect(ben.getByRole("heading", { name: "Join “E2E shared with Ben”" })).toBeVisible();
  await ben.getByRole("button", { name: "Join the room" }).click();
  await expect(ben.getByTestId("viewer-badge")).toBeVisible();
  await expect(ben.getByTestId("sheet-item")).toHaveCount(1);
  await expect(ben.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(ben.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  await ben.getByLabel("New comment").fill("Could the desk go by the window?");
  await ben.getByRole("button", { name: "Post comment" }).click();
  await expect(ben.getByTestId("comment-list")).toContainText("Could the desk go by the window?");

  // The link was single use.
  await ben.goto(link);
  await expect(ben.getByRole("heading", { name: "Invitation not working" })).toBeVisible();

  await page.reload();
  await openTab(page, "History");
  await expect(page.getByTestId("comment-list")).toContainText(BEN);
  await page.getByRole("button", { name: "Share" }).click();
  const members = page.getByTestId("member-list");
  await expect(members).toContainText(BEN);
  await members.getByLabel(`Role of ${BEN}`).selectOption("editor");

  await ben.goto(room);
  // An editor gets the editing controls; Save itself appears once there is a change.
  await expect(ben.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await expect(ben.getByText("Shared with you, can edit")).toBeVisible();
  await expect(ben.getByRole("button", { name: "Share" })).toHaveCount(0);

  // The panel is still open from changing Ben's role.
  await page.getByTestId("member-list").getByRole("button", { name: `Remove ${BEN}` }).click();
  await expect(page.getByTestId("member-list")).toHaveCount(0);
  await ben.reload();
  await expect(ben.getByText("That room does not exist.")).toBeVisible();
  await context.close();
});
