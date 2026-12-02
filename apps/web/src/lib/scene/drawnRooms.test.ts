import { describe, expect, it } from "vitest";

import { backAgainstWall } from "./align";
import { footprint } from "./footprint";
import { gapsAround } from "./gaps";
import { endNames, wallInfos } from "./openings";
import { findSpot } from "./placement";
import { leavesRoom } from "./quickfit";
import { snapPosition } from "./snap";
import { DEFAULT_RULES, type Item, type Point, type Scene } from "./types";
import { wallLabel } from "./wallLabel";

const P = (...pairs: [number, number][]): Point[] => pairs.map(([x_mm, y_mm]) => ({ x_mm, y_mm }));
// A rectangle with its bottom-right corner cut off at 45°: wall C is the diagonal.
const ANGLED = P([0, 0], [4000, 0], [4000, 2000], [3000, 3000], [0, 3000]);

const item = (patch: Partial<Item> = {}): Item => ({
  id: "a", name: "Bookcase", kind: "storage", width_mm: 800, depth_mm: 300, height_mm: 1800,
  x_mm: 2000, y_mm: 1500, rotation_deg: 0, dimension_source: "user_confirmed", elevation_mm: 0,
  access: [], locked: false, appearance: null, shopping: null, ...patch,
});
const scene = (items: Item[] = [], vertices = ANGLED): Scene => ({
  schema_version: 3, display_unit: "cm",
  room: { vertices, ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null },
  items, obstacles: [], rules: { ...DEFAULT_RULES }, budget: null,
});

describe("walls at an angle", () => {
  it("are named by the two directions they face, and measured along their true length", () => {
    const diagonal = wallInfos(scene().room)[2]!;
    expect(diagonal.side).toBe("bottom-right");
    expect(diagonal.lengthMm).toBeCloseTo(Math.hypot(1000, 1000));
    expect(endNames(diagonal)).toEqual({ near: "left", far: "right" });
  });

  it("a piece can stand with its back against one, inside the room", () => {
    const spot = backAgainstWall(item({ x_mm: 3200, y_mm: 2200 }), scene().room, 2)!;
    expect(spot.rotation_deg).toBe(135); // facing up and to the left, into the room
    const placed = footprint({ ...item(), ...spot });
    expect(leavesRoom(scene(), placed)).toBe(false);
    // Flush: its back corners are within a millimetre of the wall.
    const depth = (c: [number, number]) => ((c[0] - 3000) + (c[1] - 3000)) / -Math.SQRT2;
    expect(Math.min(...placed.map(depth))).toBeLessThan(1);
    expect(backAgainstWall(item({ width_mm: 1500 }), scene().room, 2)).toBeNull();
  });

  it("snap a matching piece flush, without pushing it through", () => {
    const turned = item({ rotation_deg: 135 });
    const at = snapPosition(scene([turned]), turned, 3330, 2330, { gridMm: 50, thresholdMm: 80 });
    const placed = footprint({ ...turned, ...at });
    expect(leavesRoom(scene(), placed)).toBe(false);
    const depth = (c: [number, number]) => (6000 - c[0] - c[1]) / Math.SQRT2;
    expect(Math.min(...placed.map(depth))).toBeLessThan(1.5);
  });

  it("make the gap figure unknown rather than wrong", () => {
    // Right of this desk, the diagonal is nearer than the right-hand wall.
    const desk = item({ x_mm: 2600, y_mm: 2700, width_mm: 600, depth_mm: 400 });
    const right = gapsAround(scene([desk]), desk).find((g) => g.side === "right");
    expect(right).toBeUndefined();
    const left = gapsAround(scene([desk]), desk).find((g) => g.side === "left");
    expect(left?.distanceMm).toBe(2300);
  });

  it("new pieces start inside the room, not in the cut-off corner", () => {
    const crowded = scene([], P([0, 0], [1200, 0], [1200, 600], [600, 1200], [0, 1200]));
    const spot = findSpot(crowded, item({ width_mm: 500, depth_mm: 500 }));
    expect(leavesRoom(crowded, footprint(item({ width_mm: 500, depth_mm: 500, ...spot })))).toBe(false);
  });
});

describe("wall labels", () => {
  it("shorten on walls that are short on screen", () => {
    expect(wallLabel("A", 4000, "cm", 10)).toBe("A · 400 cm");
    expect(wallLabel("B", 600, "cm", 10)).toBe("B 60");
    expect(wallLabel("C", 300, "cm", 10)).toBe("C");
  });
});
