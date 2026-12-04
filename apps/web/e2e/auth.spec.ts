/** Sign-in through the real test provider, isolation between two users, and deletion. */
import { expect, test } from "@playwright/test";

import { ANA, BEN, completeProviderLogin, freshUser, signIn } from "./accounts";
import { addMeasured, createRoom, planItem } from "./helpers";

const signedOut = { cookies: [], origins: [] };

test.describe("signed out", () => {
  test.use({ storageState: signedOut });

  test("nothing private is shown, and sign-in returns to the page asked for", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Measure a new room" })).toHaveCount(0);

    const wanted = "/studio/00000000-0000-4000-8000-00000000abcd";
    await signIn(page, ANA, wanted);

    await expect(page).toHaveURL(wanted);
    await expect(page.getByRole("alert").filter({ hasText: "does not exist" })).toBeVisible();
    const cookie = (await page.context().cookies()).find((c) => c.name === "roomfit_session")!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Lax");
    // Scripts on the page cannot read the session.
    expect(await page.evaluate(() => document.cookie)).not.toContain("roomfit_session");
  });
});

test("another user cannot see or open a room", async ({ page, browser }) => {
  await createRoom(page, "E2E private to Ana");
  const url = page.url();

  const ben = await freshUser(browser, BEN);
  await expect(ben.page.getByRole("heading", { name: "Your rooms" })).toBeVisible();
  await expect(ben.page.getByRole("link", { name: /E2E private to Ana/ })).toHaveCount(0);
  await ben.page.goto(url);

  await expect(ben.page.getByRole("alert").filter({ hasText: "does not exist" })).toBeVisible();
  await expect(ben.page.getByText("E2E private to Ana")).toHaveCount(0);
  await ben.context.close();
});

test("signing out ends the session even if the cookie is replayed", async ({ browser }) => {
  const { context, page } = await freshUser(browser, ANA);
  const cookies = await context.cookies();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

  await context.addCookies(cookies);
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await context.close();
});

test("losing the session mid-edit keeps the unsaved work", async ({ browser }) => {
  const { context, page } = await freshUser(browser, ANA);
  await createRoom(page, "E2E expiry");
  await addMeasured(page, "Unsaved shelf", "80", "30", "180");
  await context.clearCookies();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  const banner = page.getByRole("alert").filter({ hasText: "signed out" });
  await expect(banner).toContainText("Your changes are still here");
  await expect(page.getByTestId("save-state")).toHaveText("Unsaved changes");

  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    banner.getByRole("link", { name: "Sign in in a new tab" }).click(),
  ]);
  await completeProviderLogin(tab, ANA);
  await expect(tab.getByRole("heading", { name: "You’re signed in again" })).toBeVisible();
  await tab.close();

  await expect(planItem(page, "Unsaved shelf")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved as version 2");
  await page.reload();
  await expect(planItem(page, "Unsaved shelf")).toBeVisible();
  await context.close();
});

test("deleting an account removes its rooms and nobody else's", async ({ page, browser }) => {
  await createRoom(page, "E2E survives deletion");
  const ben = await freshUser(browser, BEN);
  await createRoom(ben.page, "E2E Ben's room");

  await ben.page.goto("/account");
  const button = ben.page.getByRole("button", { name: "Delete account permanently" });
  await expect(button).toBeDisabled();
  await ben.page.getByLabel(/to confirm/).fill("delete my account");
  await button.click();

  await expect(ben.page).toHaveURL("/?account=deleted");
  await expect(ben.page.getByRole("status")).toHaveText("Your account and rooms were deleted.");

  // The provider login still exists; signing in again starts an empty account.
  await signIn(ben.page, BEN);
  await expect(ben.page.getByRole("heading", { name: "Start with one room" })).toBeVisible();
  await ben.context.close();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /E2E survives deletion/ })).toBeVisible();
});

test("a request from another site is refused through the web proxy", async ({ page }) => {
  const refused = await page.request.post("/api/auth/logout", {
    headers: { origin: "https://evil.example" },
  });
  expect(refused.status()).toBe(403);

  // The session is untouched.
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Account" })).toContainText(ANA);
});
