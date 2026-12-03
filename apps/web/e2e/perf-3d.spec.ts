/**
 * Measurements, not pass/fail tests: download sizes of the studio and its 3D
 * view, and frame times while orbiting rooms of 20, 60 and 200 catalog pieces,
 * at full speed and with the CPU slowed 4x (Chromium's emulation of a weaker
 * device; the GPU is not slowed). Skipped unless RF_PERF=1:
 *
 *   $env:RF_PERF = "1"; $env:PW_CHANNEL = "msedge"; npx playwright test e2e/perf-3d.spec.ts
 *
 * Numbers depend on the machine; the docs record which one.
 */
import { writeFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

test.skip(!process.env.RF_PERF, "measurements run only with RF_PERF=1");
test.setTimeout(240_000);

const FAMILIES = [
  ["panel-bed", "bed", 1450, 2050, 1000, "oak"],
  ["square-arm-sofa", "sofa", 1750, 900, 800, "olive"],
  ["dining-table", "table", 1600, 900, 750, "walnut"],
  ["dining-chair", "chair", 450, 520, 850, "oak"],
  ["open-bookcase", "storage", 900, 300, 1800, "white"],
  ["hinged-wardrobe", "wardrobe", 1500, 600, 2100, "white"],
  ["pedestal-desk", "desk", 1300, 650, 750, "walnut"],
  ["office-chair", "chair", 650, 650, 1050, "charcoal"],
  ["chest-of-drawers", "storage", 800, 450, 850, "sage-paint"],
  ["floor-lamp", "other", 400, 400, 1600, "black-steel"],
] as const;

/** A grid of pieces 2.3 m apart, in a room just big enough for them. */
function sceneWith(count: number) {
  const columns = Math.ceil(Math.sqrt(count));
  const step = 2300;
  const side = columns * step + 400;
  const items = Array.from({ length: count }, (_, i) => {
    const [family, kind, width, depth, height, finish] = FAMILIES[i % FAMILIES.length]!;
    return {
      id: `p${i}`, name: `${family} ${i}`, kind, width_mm: width, depth_mm: depth,
      height_mm: height, elevation_mm: 0,
      x_mm: 200 + (i % columns) * step + step / 2, y_mm: 200 + Math.floor(i / columns) * step + step / 2,
      rotation_deg: 0, dimension_source: "unconfirmed", access: [], locked: false,
      appearance: { family_id: family, finish_id: finish },
    };
  });
  return {
    schema_version: 3, display_unit: "cm",
    room: {
      vertices: [{ x_mm: 0, y_mm: 0 }, { x_mm: side, y_mm: 0 }, { x_mm: side, y_mm: side }, { x_mm: 0, y_mm: side }],
      ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false,
    },
    items, obstacles: [],
    rules: { walkway_width_mm: null, fit_margin_mm: 10, window_clearance_mm: 100 },
  };
}

async function createProject(page: Page, count: number): Promise<string> {
  const response = await page.request.post("/api/v1/projects", {
    data: { name: `Perf ${count}`, scene: sceneWith(count) },
    headers: { origin: new URL(page.url() || "http://localhost:3110").origin },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** JavaScript transferred (compressed bytes) while `action` runs, split by whether it holds three.js. */
async function scriptBytes(page: Page, action: () => Promise<void>) {
  const scripts: Promise<{ bytes: number; three: boolean }>[] = [];
  const onResponse = (response: import("@playwright/test").Response) => {
    if (response.request().resourceType() !== "script") return;
    scripts.push(
      (async () => {
        const sizes = await response.request().sizes().catch(() => null);
        const body = await response.text().catch(() => "");
        // -1 when the size isn't known (served from cache): counts as nothing.
        return { bytes: Math.max(0, sizes?.responseBodySize ?? 0), three: body.includes("WebGLRenderer") };
      })(),
    );
  };
  page.on("response", onResponse);
  await action();
  await page.waitForLoadState("networkidle");
  page.off("response", onResponse);
  const all = await Promise.all(scripts);
  const sum = (list: typeof all) => list.reduce((total, s) => total + s.bytes, 0);
  return { total: sum(all), three_d_chunks: sum(all.filter((s) => s.three)) };
}

/** Intervals between animation frames while the camera is dragged around. */
async function orbitFrameTimes(page: Page) {
  const canvas = page.getByRole("img", { name: /3D view of the room/ });
  const box = (await canvas.boundingBox())!;
  await page.evaluate(() => {
    const times: number[] = [];
    (window as unknown as { __frames: number[] }).__frames = times;
    const tick = (t: number) => {
      times.push(t);
      if (times.length < 100_000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 0; i < 180; i++) {
    await page.mouse.move(cx + Math.sin(i / 15) * box.width * 0.3, cy + Math.cos(i / 20) * 40);
  }
  await page.mouse.up();
  const times = await page.evaluate(() => (window as unknown as { __frames: number[] }).__frames.slice());
  const gaps = times.slice(1).map((t, i) => t - times[i]!).sort((a, b) => a - b);
  const pick = (q: number) => Number(gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))]!.toFixed(1));
  return { frames: gaps.length, p50_ms: pick(0.5), p95_ms: pick(0.95), max_ms: pick(1) };
}

test("measure 3D load size and frame times", async ({ page, browser }) => {
  const results: Record<string, unknown> = {};
  await page.goto("/");
  const ids = { 20: await createProject(page, 20), 60: await createProject(page, 60), 200: await createProject(page, 200) };

  // A new context with the same sign-in and an empty cache: cached scripts
  // would hide download sizes. The studio opens in split view, so the 3D code
  // is part of its first load.
  const fresh = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: await page.context().storageState(),
  });
  const cold = await fresh.newPage();
  results.studio_js_bytes = await scriptBytes(cold, async () => {
    await cold.goto(`/studio/${ids[20]}`);
    await expect(cold.getByTestId("fit-status")).toBeVisible();
    await expect(cold.getByRole("img", { name: /3D view of the room/ })).toBeVisible();
  });
  await fresh.close();

  const cdp = await page.context().newCDPSession(page);
  for (const throttle of [1, 4]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    for (const count of [20, 60, 200] as const) {
      await page.goto(`/studio/${ids[count]}`);
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(page.getByRole("img", { name: /3D view of the room/ })).toBeVisible();
      await page.waitForTimeout(1500); // shaders compile on the first frames
      results[`orbit_${count}_items_cpu_x${throttle}`] = await orbitFrameTimes(page);
    }
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  const report = JSON.stringify(results, null, 2);
  console.log(report);
  writeFileSync("test-results/perf-3d.json", report);
});
