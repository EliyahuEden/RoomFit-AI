import { expect, type Page } from "@playwright/test";

export async function createRoom(page: Page, name: string) {
  await page.goto("/new");
  await page.getByLabel("Room name").fill(name);
  await page.getByLabel("Room width (cm)").fill("400");
  await page.getByLabel("Room depth (cm)").fill("300");
  await page.getByLabel("Ceiling height (cm)").fill("260");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/studio\//);
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

export async function addMeasured(page: Page, name: string, width: string, depth: string, height: string) {
  await page.getByRole("button", { name: "My furniture" }).click();
  const form = page.getByRole("form", { name: "Just for this room" });
  await form.getByLabel("Item name").fill(name);
  await form.getByLabel("Width (cm)").fill(width);
  await form.getByLabel("Depth (cm)").fill(depth);
  await form.getByLabel("Height (cm)").fill(height);
  await form.getByLabel("I measured these sizes myself").check();
  await form.getByRole("button", { name: "Add to room" }).click();
}

export const planItem = (page: Page, name: string) =>
  page.locator(`[data-testid=plan-item][data-item-name="${name}"]`);

export const outline = (page: Page, name: string) =>
  planItem(page, name).locator("polygon").getAttribute("points");

export async function typeInto(page: Page, label: string, value: string) {
  const field = page.getByLabel(label);
  await field.fill(value);
  await field.press("Enter");
}

export const status = (page: Page) => page.getByTestId("fit-status");
export const NO_COLLISIONS = /No conflicts · partly checked/;

/** The studio's right panel is tabbed: Fit, Item, Suggestions, History. */
export const openTab = (page: Page, name: "Fit" | "Item" | "Suggestions" | "History") =>
  page.getByRole("tab", { name }).click();

/** A real JPEG, drawn in the browser so no image file is checked in. */
export async function jpeg(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#c9b79a";
    context.fillRect(0, 0, 1600, 1200);
    context.fillStyle = "#596a50";
    context.fillRect(900, 600, 500, 300);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/jpeg", 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  });
  return Buffer.from(base64, "base64");
}
