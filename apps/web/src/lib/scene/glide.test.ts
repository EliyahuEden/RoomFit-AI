import { describe, expect, it } from "vitest";

import { blendScenes, easeOutExpo, turnBetween } from "./glide";
import type { Item, Scene } from "./types";

const piece = (id: string, x: number, y: number, rotation: number): Item => ({
  id, name: id, kind: "chair", width_mm: 500, depth_mm: 500, height_mm: 800, elevation_mm: 0,
  x_mm: x, y_mm: y, rotation_deg: rotation, dimension_source: "user_confirmed", access: [],
  locked: false, shopping: null, appearance: null,
} as Item);

const scene = (items: Item[]) => ({ items } as unknown as Scene);

describe("turnBetween", () => {
  it("turns the short way round", () => {
    expect(turnBetween(350, 10)).toBe(20);
    expect(turnBetween(10, 350)).toBe(-20);
    expect(turnBetween(0, 180)).toBe(-180);
    expect(turnBetween(90, 90)).toBe(0);
  });
});

describe("blendScenes", () => {
  const from = scene([piece("a", 0, 0, 350), piece("gone", 5, 5, 0)]);
  const to = scene([piece("a", 1000, 2000, 10), piece("new", 300, 300, 90)]);

  it("slides and turns pieces in both scenes", () => {
    const half = blendScenes(from, to, 0.5);
    const a = half.items.find((item) => item.id === "a")!;
    expect(a.x_mm).toBe(500);
    expect(a.y_mm).toBe(1000);
    expect(a.rotation_deg).toBe(0);
  });

  it("shows new pieces where they end and drops removed ones", () => {
    const half = blendScenes(from, to, 0.5);
    expect(half.items.map((item) => item.id)).toEqual(["a", "new"]);
    expect(half.items[1]).toBe(to.items[1]);
  });

  it("ends exactly on the target scene", () => {
    expect(blendScenes(from, to, 1)).toBe(to);
  });
});

describe("easeOutExpo", () => {
  it("starts at 0, ends at 1 and rises fast", () => {
    expect(easeOutExpo(0)).toBe(0);
    expect(easeOutExpo(1)).toBe(1);
    expect(easeOutExpo(0.3)).toBeGreaterThan(0.8);
  });
});
