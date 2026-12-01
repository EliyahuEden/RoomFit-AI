/** Every text colour in the design system must stay readable on its surfaces. */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const token = (name: string): string => {
  const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i"));
  if (!match) throw new Error(`missing token ${name}`);
  return match[1]!;
};

function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT = ["ink", "muted", "accent", "wood-ink", "conflict", "caution", "valid"];
const SURFACES = ["paper", "sheet", "wash"];

describe("text contrast (WCAG AA, 4.5:1)", () => {
  it.each(TEXT.flatMap((text) => SURFACES.map((surface) => [text, surface])))(
    "%s on %s",
    (text, surface) => {
      expect(contrast(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([
    ["conflict", "conflict-wash"],
    ["caution", "caution-wash"],
    ["valid", "valid-wash"],
    ["accent", "accent-wash"],
    ["sheet", "ink"],
    ["sheet", "accent"],
  ])("%s on %s", (text, surface) => {
    expect(contrast(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("decorative colours are kept out of body text", () => {
  // Olive and wood are below 4.5:1 on paper; they are for fills and large text.
  it.each(["olive", "wood"])("%s stays below the body-text threshold", (name) => {
    const ratio = contrast(token(name), token("paper"));
    expect(ratio).toBeLessThan(4.5);
    expect(ratio).toBeGreaterThanOrEqual(3); // still fine for large text and fills
  });
});

describe("plan labels on furniture finishes", () => {
  const catalog = JSON.parse(
    readFileSync(new URL("../../../api/roomfit/furniture/catalog.json", import.meta.url), "utf8"),
  ) as { finishes: { id: string; color: string }[] };

  it.each(catalog.finishes.map((f) => [f.id, f.color]))("ink is readable on %s", async (_id, color) => {
    const { mix } = await import("./three/materials");
    const { PLAN_LIFT, PLAN_PAPER } = await import("../features/studio/colors");
    expect(contrast(token("ink"), mix(color, PLAN_PAPER, PLAN_LIFT))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("plan ink", () => {
  it("matches the ink token", async () => {
    const { PLAN_INK } = await import("../features/studio/colors");
    expect(PLAN_INK).toBe(token("ink"));
  });
});
