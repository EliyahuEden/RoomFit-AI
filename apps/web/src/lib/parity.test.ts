/** 2D, 3D and the Python engine must agree on where an item is. */
import { Euler, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import cases from "../../../../contracts/footprint-cases.json";
import { footprint, walls } from "./scene/footprint";
import { lShape, rectangle } from "./scene/room";
import type { ItemKind } from "./scene/types";
import { framingDistance, furnitureParts, itemTransform, MM, SHAPES } from "./three/model";

describe.each(cases)("$name", ({ item, corners }) => {
  it("2D footprint matches the shared vectors", () => {
    footprint(item).flat().forEach((value, i) => {
      expect(value).toBeCloseTo(corners.flat()[i]!, 5);
    });
  });

  it("the 3D transform puts the model's corners on the same points", () => {
    const { position, rotationY } = itemTransform(item);
    const halfW = (item.width_mm * MM) / 2;
    const halfD = (item.depth_mm * MM) / 2;
    const local = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ];
    local.forEach(([x, z], i) => {
      const world = new Vector3(x, 0, z)
        .applyEuler(new Euler(0, rotationY, 0))
        .add(new Vector3(...position));
      expect(world.x / MM).toBeCloseTo(corners[i]![0]!, 5);
      expect(world.z / MM).toBeCloseTo(corners[i]![1]!, 5);
    });
  });
});

const KINDS: ItemKind[] = [
  "bed", "wardrobe", "desk", "chair", "sofa", "table", "storage", "rug", "other",
];
const SIZES: [number, number, number][] = [
  [1400, 2000, 500],
  [600, 600, 1000],
  [10, 10, 10],
  [3000, 100, 2400],
];

const MODELS: [ItemKind, string | null][] = [
  ...KINDS.map((kind): [ItemKind, null] => [kind, null]),
  ...SHAPES.map((shape): [ItemKind, string] => ["other", shape]),
];

describe.each(MODELS)("3D %s %s model", (kind, shape) => {
  it.each(SIZES)("fills exactly its %i x %i x %i envelope", (w, d, h) => {
    const parts = furnitureParts(kind, w, d, h, shape);
    const extent = (axis: 0 | 1 | 2) => {
      const lows = parts.map((p) => p.center[axis] - p.size[axis] / 2);
      const highs = parts.map((p) => p.center[axis] + p.size[axis] / 2);
      return [Math.min(...lows), Math.max(...highs)];
    };
    const expected = [
      [(-w * MM) / 2, (w * MM) / 2],
      [0, h * MM],
      [(-d * MM) / 2, (d * MM) / 2],
    ];
    for (const axis of [0, 1, 2] as const) {
      expect(extent(axis)[0]).toBeCloseTo(expected[axis]![0]!, 9);
      expect(extent(axis)[1]).toBeCloseTo(expected[axis]![1]!, 9);
    }
    for (const part of parts) for (const size of part.size) expect(size).toBeGreaterThan(0);
    // Inside the envelope, part by part, not only as a whole.
    for (const part of parts) {
      for (const axis of [0, 1, 2] as const) {
        expect(part.center[axis] - part.size[axis] / 2).toBeGreaterThanOrEqual(expected[axis]![0]! - 1e-9);
        expect(part.center[axis] + part.size[axis] / 2).toBeLessThanOrEqual(expected[axis]![1]! + 1e-9);
      }
    }
  });
});

describe("wall normals", () => {
  const room = (vertices: ReturnType<typeof rectangle>) => ({
    vertices,
    ceiling_height_mm: 2600,
  });

  it.each([
    ["rectangle", rectangle(4000, 3000)],
    ["rectangle, reversed winding", rectangle(4000, 3000).reverse()],
    ["L-shape, mirrored", lShape(4000, 3000, 1500, 1200, "top-left")],
  ])("point into the %s", (_name, vertices) => {
    const outline = walls(room(vertices));
    for (const wall of outline) {
      // 1 mm inward from the middle of each wall must be inside (odd ray crossings).
      const x = (wall.a.x_mm + wall.b.x_mm) / 2 + wall.inward[0];
      const y = (wall.a.y_mm + wall.b.y_mm) / 2 + wall.inward[1];
      const crossings = outline.filter(
        ({ a, b }) => a.x_mm === b.x_mm && a.x_mm > x &&
          Math.min(a.y_mm, b.y_mm) < y && y < Math.max(a.y_mm, b.y_mm),
      ).length;
      expect(crossings % 2).toBe(1);
    }
  });
});

describe("camera framing", () => {
  it.each([0.4, 0.55, 1, 2.5])("keeps the whole sphere in view at aspect %f", (aspect) => {
    const distance = framingDistance(3, 40, aspect);
    const vertical = (40 * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * aspect);
    const angularRadius = Math.asin(3 / distance);
    expect(angularRadius).toBeLessThanOrEqual(Math.min(vertical, horizontal) + 1e-9);
  });
});
