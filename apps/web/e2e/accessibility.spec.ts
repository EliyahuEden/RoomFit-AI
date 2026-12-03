/**
 * Automated accessibility check (axe-core, WCAG 2.1 A and AA rules) on the
 * main pages. It fails on serious or critical problems. Automated rules find
 * only part of what matters; keyboard paths are tested in the other specs.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom } from "./helpers";

const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

type Violation = { id: string; impact: string | null; help: string; nodes: { target: string[] }[] };

async function audit(page: Page): Promise<string[]> {
  // Colours mid-transition would be measured as they pass through, so wait
  // for every finite animation or transition to end.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  // Evaluated, not added as a script tag, so the page's CSP doesn't block it.
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: Violation[] }> } }).axe;
    const result = await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return result.violations;
  });
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
}

const pages: [string, (page: Page) => Promise<void>][] = [
  ["rooms list", async (page) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }],
  ["new room", async (page) => {
    await page.goto("/new");
    await expect(page.getByLabel("Room name")).toBeVisible();
  }],
  ["studio", async (page) => {
    await createRoom(page, "E2E accessibility");
    await addMeasured(page, "Desk", "120", "60", "75");
    await expect(page.getByTestId("fit-status")).toBeVisible();
  }],
  ["studio room panel (estimated room, photos, colours)", async (page) => {
    await page.goto("/new");
    await page.getByRole("button", { name: "Double bedroom" }).click();
    await page.getByLabel("Room name").fill("E2E accessibility room panel");
    await page.getByRole("button", { name: "Create room" }).click();
    await page.waitForURL(/\/studio\//);
    await page.getByTestId("room-status-badge").click();
    await expect(page.getByTestId("room-status")).toBeVisible();
  }],
  ["room builder", async (page) => {
    await page.goto("/new");
    await page.getByLabel("Room width (cm)").fill("400");
    await page.getByLabel("Room depth (cm)").fill("350");
    await page.getByLabel("Ceiling height (cm)").fill("260");
    await page.getByRole("button", { name: "Custom shape" }).click();
    await expect(page.getByTestId("builder-corner")).toHaveCount(4);
  }],
  ["account", async (page) => {
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Account", exact: true, level: 1 })).toBeVisible();
  }],
  ["privacy", async (page) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }],
];

for (const [name, open] of pages) {
  test(`no serious accessibility problems: ${name}`, async ({ page }) => {
    await open(page);
    expect(await audit(page)).toEqual([]);
  });
}
