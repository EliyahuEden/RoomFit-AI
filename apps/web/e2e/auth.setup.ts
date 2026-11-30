import { expect, test as setup } from "@playwright/test";

import { ANA, ANA_STATE, signIn } from "./accounts";

setup("sign in once for the room tests", async ({ page }) => {
  await signIn(page, ANA);
  await expect(page.getByRole("heading", { name: "Measure a new room" })).toBeVisible();
  await page.context().storageState({ path: ANA_STATE });
});
