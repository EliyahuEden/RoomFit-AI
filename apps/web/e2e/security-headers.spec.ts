/**
 * The production build under its Content-Security-Policy: every page still
 * works, and the browser reports no blocked script, style or request.
 */
import { expect, test, type Page } from "@playwright/test";

import { addMeasured, createRoom } from "./helpers";

/** Collects what the browser blocked, from the page's own violation events. */
async function watchViolations(page: Page): Promise<string[]> {
  const blocked: string[] = [];
  await page.exposeFunction("__reportViolation", (text: string) => blocked.push(text));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __reportViolation: (t: string) => void }).__reportViolation(
        `${event.violatedDirective} blocked ${event.blockedURI || "inline"}`,
      );
    });
  });
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
      blocked.push(message.text());
    }
  });
  return blocked;
}

test("pages send a strict policy with a fresh nonce each time", async ({ page }) => {
  const first = await page.request.get("/");
  const second = await page.request.get("/");
  const policy = first.headers()["content-security-policy"]!;
  expect(policy).toContain("script-src 'self' 'nonce-");
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).not.toContain("unsafe-eval");
  expect(policy).toContain("frame-ancestors 'none'");
  const nonce = (p: string) => /'nonce-([^']+)'/.exec(p)![1];
  expect(nonce(second.headers()["content-security-policy"]!)).not.toBe(nonce(policy));
  // Next.js put this request's nonce on its own scripts.
  expect(await first.text()).toContain(`nonce="${nonce(policy)}"`);
  expect(first.headers()["permissions-policy"]).toContain("camera=()");
});

test("the studio, 3D view, sharing and print run with nothing blocked", async ({ page, browser }) => {
  const blocked = await watchViolations(page);
  await createRoom(page, "E2E policy room");
  await addMeasured(page, "Bed", "140", "200", "50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved · version 2");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByRole("img", { name: /3D view of the room/ })).toBeVisible();

  await page.getByRole("button", { name: "Share" }).click();
  const panel = page.getByRole("region", { name: "Share this room" });
  await panel.getByRole("button", { name: "Make link" }).click();
  const url = await panel.getByTestId("new-share-link").getByRole("textbox").inputValue();
  await page.getByRole("link", { name: "Printable plan of version 2" }).click();
  await expect(page.getByTestId("sheet-plan")).toBeVisible();

  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await visitor.newPage();
  const guestBlocked = await watchViolations(guest);
  await guest.goto("/");
  await guest.getByRole("button", { name: "See it in 3D" }).click();
  await expect(guest.getByRole("img", { name: /3D view of the room/ })).toBeVisible();
  await guest.goto(url);
  await expect(guest.getByTestId("sheet-item")).toHaveCount(1);
  await visitor.close();

  expect(blocked).toEqual([]);
  expect(guestBlocked).toEqual([]);
});
