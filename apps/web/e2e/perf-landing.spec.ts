/**
 * Landing page load, measured with the browser's own performance APIs (not
 * Lighthouse): largest contentful paint, layout shift, and compressed bytes.
 * Skipped unless RF_PERF=1. A cold load each time; with the CPU slowed 4x too.
 */
import { writeFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

test.skip(!process.env.RF_PERF, "measurements run only with RF_PERF=1");
test.use({ storageState: { cookies: [], origins: [] } });

test("measure landing page load", async ({ browser }) => {
  const results: Record<string, unknown> = {};
  for (const throttle of [1, 4]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    let script = 0;
    let total = 0;
    page.on("response", async (response) => {
      const sizes = await response.request().sizes().catch(() => null);
      const bytes = sizes?.responseBodySize ?? 0;
      total += bytes;
      if (response.request().resourceType() === "script") script += bytes;
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("sample-room")).toBeVisible();
    await page.waitForTimeout(1000);
    const vitals = await page.evaluate(
      () =>
        new Promise<{ lcp: number; cls: number; fcp: number }>((resolve) => {
          let lcp = 0;
          let cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) lcp = entry.startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
              if (!entry.hadRecentInput) cls += entry.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
          const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
          setTimeout(() => resolve({ lcp, cls, fcp }), 300);
        }),
    );
    results[`cpu_x${throttle}`] = {
      fcp_ms: Math.round(vitals.fcp),
      lcp_ms: Math.round(vitals.lcp),
      cls: Number(vitals.cls.toFixed(3)),
      script_bytes: script,
      total_bytes: total,
    };
    await context.close();
  }
  const report = JSON.stringify(results, null, 2);
  console.log(report);
  writeFileSync("test-results/perf-landing.json", report);
});
