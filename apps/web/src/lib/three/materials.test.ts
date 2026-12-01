import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { mix, surfaceOf } from "./materials";
import { furnitureParts, SHAPES } from "./model";
import { paintOrder, thumbnail } from "./thumbnail";

const catalog = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../api/roomfit/furniture/catalog.json"), "utf-8"),
) as { families: { id: string; shape: string; kind: string }[] };

describe("catalog models", () => {
  it("every catalog family has its own model", () => {
    for (const family of catalog.families) expect(SHAPES).toContain(family.shape);
  });
});

describe("surfaces", () => {
  it("mixes colours channel by channel", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#c9a57d", "#c9a57d", 0.7)).toBe("#c9a57d");
  });

  it("shades and lightens the finish, keeps fixed materials", () => {
    expect(surfaceOf("main", "#c9a57d", "wood").color).toBe("#c9a57d");
    expect(surfaceOf("shade", "#c9a57d", "wood").color).toBe(mix("#c9a57d", "#000000", 0.22));
    expect(surfaceOf("bedding", "#c9a57d", "wood").color).toBe("#f2eee6");
    expect(surfaceOf("main", "#6f7f8d", "fabric").roughness).toBeGreaterThan(0.9);
  });

  it("a conflict tints every part, fixed materials too, close to the conflict colour", () => {
    const distance = (a: string, b: string) => {
      const c = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
      return Math.hypot(...c(a).map((v, i) => v - c(b)[i]!));
    };
    for (const tone of ["main", "shade", "bedding", "metal", "lampshade"] as const) {
      for (const base of ["#c9a57d", "#eeebe3", "#40443f"]) {
        const color = surfaceOf(tone, base, "wood", "#c4553a").color;
        expect(distance(color, "#c4553a")).toBeLessThan(0.3 * distance(base, "#c4553a") + 60);
        expect(color).not.toBe(surfaceOf(tone, base, "wood").color);
      }
    }
  });
});

describe("thumbnails", () => {
  it.each(SHAPES)("%s draws visible faces inside its view box", (shape) => {
    const parts = furnitureParts("other", 1200, 600, 800, shape);
    const picture = thumbnail(parts, () => "#c9a57d");
    expect(picture.faces.length).toBeGreaterThan(0);
    const [x, y, w, h] = picture.viewBox.split(" ").map(Number) as [number, number, number, number];
    for (const face of picture.faces) {
      for (const point of face.points.split(" ")) {
        const [px, py] = point.split(",").map(Number) as [number, number];
        expect(px).toBeGreaterThanOrEqual(x);
        expect(px).toBeLessThanOrEqual(x + w);
        expect(py).toBeGreaterThanOrEqual(y);
        expect(py).toBeLessThanOrEqual(y + h);
      }
    }
  });

  it("is deterministic", () => {
    const parts = furnitureParts("other", 1600, 900, 750, "table-round");
    expect(thumbnail(parts, () => "#7b553a")).toEqual(thumbnail(parts, () => "#7b553a"));
  });
});

describe("paint order", () => {
  const cube = (x: number, y: number, z: number) => ({
    size: [1, 1, 1] as [number, number, number],
    center: [x, y, z] as [number, number, number],
  });

  it("draws a part behind another first, along any axis", () => {
    // Listed front to back; drawn back to front.
    expect(paintOrder([cube(2, 0, 0), cube(0, 0, 0)])).toEqual([1, 0]);
    expect(paintOrder([cube(0, 2, 0), cube(0, 0, 0)])).toEqual([1, 0]);
    expect(paintOrder([cube(0, 0, 2), cube(0, 0, 0)])).toEqual([1, 0]);
  });

  it("puts a thin top over a wide base, whatever their centres say", () => {
    // A seat cushion on a long base: by centre depth alone the base's front
    // would cover it.
    const base = { size: [4, 1, 1] as [number, number, number], center: [0, 0.5, 0] as [number, number, number] };
    const cushion = { size: [0.8, 0.2, 0.8] as [number, number, number], center: [-1.5, 1.1, 0] as [number, number, number] };
    expect(paintOrder([cushion, base])).toEqual([1, 0]);
  });
});
