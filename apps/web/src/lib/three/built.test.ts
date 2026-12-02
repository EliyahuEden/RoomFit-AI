import { describe, expect, it } from "vitest";

import { builtParts, type BuiltParams } from "./built";
import { MM, type Part } from "./model";

const BASE: BuiltParams = {
  fronts: "drawers", columns: 2, rows: 3, base: "legs", handle: "bar", body_color: "#c9a57d",
  front_color: null, accent_color: null,
};

function extents(parts: Part[]) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, part.center[i]! - part.size[i]! / 2);
      max[i] = Math.max(max[i]!, part.center[i]! + part.size[i]! / 2);
    }
  }
  return { min, max };
}

const VARIANTS: BuiltParams[] = [
  BASE,
  { ...BASE, fronts: "doors", columns: 2, rows: 1, base: "plinth", handle: "knob" },
  { ...BASE, fronts: "open", columns: 3, rows: 5, base: "none", handle: "none" },
  { ...BASE, fronts: "drawers", columns: 1, rows: 6, base: "none", handle: "none" },
];

describe.each(VARIANTS)("$fronts, $columns x $rows on $base", (params) => {
  it("fills exactly the measured box", () => {
    const [w, d, h] = [1200, 450, 900];
    const { min, max } = extents(builtParts(params, w, d, h));
    expect(min[0]).toBeCloseTo((-w / 2) * MM, 6);
    expect(max[0]).toBeCloseTo((w / 2) * MM, 6);
    expect(min[1]).toBeCloseTo(0, 6);
    expect(max[1]).toBeCloseTo(h * MM, 6);
    expect(min[2]).toBeCloseTo((-d / 2) * MM, 6);
    expect(max[2]).toBeCloseTo((d / 2) * MM, 6);
  });

  it("every part has its own colour and a real size", () => {
    for (const part of builtParts(params, 1200, 450, 900)) {
      expect(part.color).toMatch(/^#[0-9a-f]{6}$/);
      part.size.forEach((s) => expect(s).toBeGreaterThan(0));
    }
  });
});

it("draws one front and one handle per cell", () => {
  const parts = builtParts({ ...BASE, front_color: "#eeebe3", accent_color: "#222222" }, 1200, 450, 900);
  expect(parts.filter((p) => p.color === "#eeebe3")).toHaveLength(6);
  // 4 legs and 6 handles take the accent colour.
  expect(parts.filter((p) => p.color === "#222222")).toHaveLength(10);
});

it("open shelves have a shelf between each row", () => {
  const parts = builtParts({ ...BASE, fronts: "open", rows: 4, columns: 1, handle: "none", base: "none" }, 800, 300, 1800);
  // sides, top, bottom and back, then 3 shelves.
  expect(parts).toHaveLength(5 + 3);
});
