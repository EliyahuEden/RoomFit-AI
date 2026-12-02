/**
 * Throwaway accounts of the LOCAL test provider only. Their definition, and the
 * reason it is safe to publish them, is in infra/dex/config.yaml.
 */
import { expect, type Browser, type Page } from "@playwright/test";

const TEST_PASSWORD = "roomfit-test-only";

export const ANA = "ana@example.test";
export const BEN = "ben@example.test";

export const ANA_STATE = "e2e/.auth/ana.json";

/** Fill in the test provider's own sign-in page. */
export async function completeProviderLogin(page: Page, email: string) {
  await page.waitForURL(/127\.0\.0\.1:5556\/dex\//);
  await page.locator("#login").fill(email);
  await page.locator("#password").fill(TEST_PASSWORD);
  await page.locator("#submit-login").click();
}

export async function signIn(page: Page, email: string, from = "/") {
  await page.goto(from);
  await page.getByRole("link", { name: "Sign in" }).first().click();
  await completeProviderLogin(page, email);
}

/** A separate browser with no cookies, signed in as `email`. */
export async function freshUser(browser: Browser, email: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await signIn(page, email);
  await expect(page.getByRole("navigation", { name: "Account" })).toContainText(email);
  return { context, page };
}
