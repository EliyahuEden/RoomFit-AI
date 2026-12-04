/**
 * The furniture catalog: find a piece, choose its size and finish, add it, and
 * keep its look through save and reload. Looks never change a fit result.
 */
import { expect, test, type Page } from "@playwright/test";

import { createRoom, openTab, planItem } from "./helpers";

const catalog = (page: Page) => page.getByRole("region", { name: "Catalog" });
const families = (page: Page) => page.getByTestId("catalog-family");
/** A finish swatch in the item panel. */
const itemFinish = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Finish" }).getByRole("radio", { name });

test("search, choose a size and finish, add, and keep the look after reload", async ({ page }) => {
  await createRoom(page, "E2E catalog");

  await expect(families(page).first()).toBeVisible();
  const all = await families(page).count();
  expect(all).toBeGreaterThanOrEqual(12);

  await page.getByRole("searchbox", { name: "Search furniture" }).fill("desk");
  await expect(families(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Office", exact: true }).click();
  await expect(families(page)).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search furniture" }).fill("");
  await expect(families(page)).toHaveCount(3); // two desks and the office chair

  await page.locator('[data-family="four-leg-desk"]').click();
  await page.getByRole("radio", { name: /Compact/ }).check();
  // The swatch is the radio's label; that is what people click.
  await page.locator('label[title="Walnut"]').click();
  await expect(page.getByRole("radio", { name: "Walnut" })).toBeChecked();
  await page.getByRole("button", { name: "Add four-leg desk to room" }).click();

  const desk = planItem(page, "Four-leg desk");
  await expect(desk).toHaveAttribute("aria-label", /100 × 55 cm/);
  await openTab(page, "Item");
  await expect(page.getByLabel("Model")).toHaveValue("four-leg-desk");
  await expect(itemFinish(page, "Walnut")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("These sizes are unconfirmed.")).toBeVisible();

  // Another finish from the item panel: looks only.
  const status = await page.getByTestId("fit-status").textContent();
  await itemFinish(page, "Light oak").click();
  await expect(page.getByTestId("fit-status")).toHaveText(status!);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await page.reload();
  await desk.click();
  await openTab(page, "Item");
  await expect(page.getByLabel("Model")).toHaveValue("four-leg-desk");
  await expect(itemFinish(page, "Light oak")).toHaveAttribute("aria-checked", "true");

  // Back to a plain shape is allowed too.
  await page.getByLabel("Model").selectOption("");
  await expect(page.getByRole("radiogroup", { name: "Finish" })).toBeHidden();
});

test("favourites follow the account, recent stays in the browser", async ({ page }) => {
  await createRoom(page, "E2E favourites");
  await page.locator('[data-family="armchair"]').click();
  await page.getByRole("button", { name: "Add to favourites" }).click();
  await expect(page.getByRole("button", { name: "Remove from favourites" })).toBeVisible();
  await page.getByRole("button", { name: "Add armchair to room" }).click();
  await page.getByRole("button", { name: "All furniture" }).click();

  await page.reload();
  await catalog(page).getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(families(page)).toHaveCount(1);
  await expect(families(page).first()).toHaveAttribute("data-family", "armchair");
  await catalog(page).getByRole("button", { name: "Recent", exact: true }).click();
  await expect(families(page).first()).toHaveAttribute("data-family", "armchair");

  // Clean up: favourites belong to the shared test account.
  await families(page).first().click();
  await page.getByRole("button", { name: "Remove from favourites" }).click();
  await page.getByRole("button", { name: "All furniture" }).click();
  await catalog(page).getByRole("button", { name: "Favourites", exact: true }).click();
  await expect(page.getByText("No favourites yet.")).toBeVisible();
});

test("filters that match nothing say so and can be cleared", async ({ page }) => {
  await createRoom(page, "E2E catalog filters");
  await page.getByLabel("Longest side").selectOption({ label: "Up to 100 cm" });
  await page.getByRole("searchbox", { name: "Search furniture" }).fill("sliding");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Show everything" }).click();
  await expect(families(page).first()).toBeVisible();
  expect(await families(page).count()).toBeGreaterThanOrEqual(12);
});

test("the 3D view offers camera presets", async ({ page }) => {
  await createRoom(page, "E2E camera");
  await page.locator('[data-family="panel-bed"]').click();
  await page.getByRole("button", { name: "Add panel bed to room" }).click();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const camera = page.getByRole("group", { name: "Camera" });
  for (const preset of ["From above", "Eye level", "Overview"]) {
    await camera.getByRole("button", { name: preset }).click();
    await expect(camera.getByRole("button", { name: preset })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("img", { name: /3D view of the room/ })).toBeVisible();
  }
});
