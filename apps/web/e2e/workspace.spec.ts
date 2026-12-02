/** Rooms list and studio conveniences: sample room, archive, templates, walls, commands. */
import { expect, test } from "@playwright/test";

import { addMeasured, createRoom, openTab, planItem } from "./helpers";

test("a sample room opens with problems to fix, and can be archived and restored", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try a sample room/ }).first().click();
  await page.waitForURL(/\/studio\//);
  await expect(page.getByRole("heading", { name: "Sample bedroom" })).toBeVisible();
  await expect(page.getByTestId("fit-status")).toHaveText("3 conflicts");
  const url = page.url();

  await page.goto("/");
  const card = page.getByTestId("room-card").filter({ has: page.locator(`a[href="${new URL(url).pathname}"]`) }).first();
  await card.getByRole("button", { name: "Archive Sample bedroom" }).click();
  await expect(card).toHaveCount(0);

  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Archived rooms" })).toBeVisible();
  const archived = page.getByTestId("room-card").filter({ has: page.locator(`a[href="${new URL(url).pathname}"]`) }).first();
  await archived.getByRole("button", { name: "Restore Sample bedroom" }).click();
  await expect(archived).toHaveCount(0);
  await page.getByRole("button", { name: "Current", exact: true }).click();
  await expect(page.locator(`a[href="${new URL(url).pathname}"]`).first()).toBeVisible();
});

test("a template fills typical sizes and keeps the room marked as estimated", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: "Double bedroom" }).click();
  await expect(page.getByLabel("Room width (cm)")).toHaveValue("350");
  await expect(page.getByRole("status").filter({ hasText: "Typical sizes" })).toBeVisible();
  await page.getByLabel("Room name").fill("E2E template room");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);
  await expect(page.getByTestId("room-status")).toHaveAttribute("data-status", "estimated");
});

test("a piece can be pushed against a wall, and commands are one keystroke away", async ({ page }) => {
  await createRoom(page, "E2E walls and commands");
  await addMeasured(page, "Desk", "120", "60", "75");
  await openTab(page, "Item");
  await page.getByRole("button", { name: "Push against the left wall" }).click();
  await expect(page.getByLabel("Centre from left (cm)")).toHaveValue("60");
  await page.getByRole("button", { name: "Push against the top wall" }).click();
  await expect(page.getByLabel("Centre from top (cm)")).toHaveValue("30");
  await expect(planItem(page, "Desk")).toHaveCount(1);

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Commands" });
  await palette.getByRole("combobox").fill("3d view");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByRole("button", { name: "3D", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill("right wall");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Centre from left (cm)")).toHaveValue("340");
});

test("preferences set the unit new rooms start in, and the account can be exported", async ({ page }) => {
  await page.goto("/account");
  const unit = page.getByLabel("New rooms start in");
  await expect(unit).toBeEnabled();
  await unit.selectOption("mm");
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.getByLabel("Reduce motion").check();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduce");

  await page.goto("/new");
  await expect(page.getByLabel("Room width (mm)")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.goto("/account");
  await page.getByRole("link", { name: "Download a copy" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^roomfit-export-\d{4}-\d{2}-\d{2}\.json$/);

  // Back to the defaults, so other tests see centimetres.
  await page.getByLabel("New rooms start in").selectOption("cm");
  await page.getByLabel("Reduce motion").uncheck();
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("the admin view is not offered to an ordinary account", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByText(/Account id/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin view" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("This page isn’t available for your account.")).toBeVisible();
});

test("rooms can be grouped into a home", async ({ page }) => {
  await createRoom(page, "E2E home bedroom");
  await createRoom(page, "E2E home study");
  await page.goto("/");
  for (const name of ["E2E home bedroom", "E2E home study"]) {
    const card = page.getByTestId("room-card").filter({ hasText: name }).first();
    await card.getByRole("button", { name: `Put ${name} in a home` }).click();
    const field = card.getByLabel(`Home for ${name}`);
    await field.fill("E2E flat");
    await field.press("Enter");
    await expect(field).toHaveCount(0);
  }
  const home = page.getByRole("region", { name: "E2E flat" });
  await expect(home.getByRole("heading", { name: /E2E flat/ })).toContainText("2 rooms");
  await expect(home.getByTestId("room-card")).toHaveCount(2);
});
