/** Planning aids: the clearance map and the shopping list with a budget. */
import { expect, test } from "@playwright/test";

import { addMeasured, createRoom, openTab } from "./helpers";

test("the clearance map shades the floor and explains itself", async ({ page }) => {
  await createRoom(page, "E2E clearance");
  await addMeasured(page, "Bed", "140", "200", "50");
  await expect(page.getByTestId("clearance-map")).toHaveCount(0);
  await page.getByLabel("Clearance map").check();
  await expect(page.getByTestId("clearance-map")).toHaveCount(1);
  await expect(page.getByTestId("clearance-legend")).toContainText("Under 60 cm");
});

test("the shopping list totals what is still to buy against the budget", async ({ page }) => {
  await createRoom(page, "E2E shopping");
  await addMeasured(page, "Desk", "120", "60", "75");
  // A piece with sizes nobody measured yet.
  await page.getByRole("button", { name: "My furniture" }).click();
  const form = page.getByRole("form", { name: "Just for this room" });
  await form.getByLabel("Item name").fill("Shelf");
  await form.getByLabel("Width (cm)").fill("80");
  await form.getByLabel("Depth (cm)").fill("30");
  await form.getByLabel("Height (cm)").fill("180");
  await form.getByRole("button", { name: "Add to room" }).click();

  await page.getByRole("tab", { name: "Shopping" }).click();
  await page.getByRole("textbox", { name: "Budget", exact: true }).fill("300");
  await page.getByRole("textbox", { name: "Budget", exact: true }).press("Enter");
  await page.getByLabel("Desk is still to buy").check();
  await page.getByLabel("Price of Desk").fill("249.99");
  await page.getByLabel("Price of Desk").press("Enter");
  await page.getByLabel("Shelf is still to buy").check();
  await page.getByLabel("Price of Shelf").fill("99");
  await page.getByLabel("Price of Shelf").press("Enter");

  const total = page.getByTestId("shopping-total");
  await expect(total).toContainText("€348.99");
  await expect(total).toContainText("Over budget");
  await expect(total).toContainText("€48.99");
  await expect(page.getByLabel("Before you buy")).toContainText("Shelf: check the product’s real sizes");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await openTab(page, "Fit");
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("link", { name: "Printable plan of version 2" }).click();
  await expect(page.getByTestId("sheet-shopping")).toContainText("€348.99");
  await expect(page.getByTestId("sheet-shopping")).toContainText("€48.99 over the budget of €300.00");
});
