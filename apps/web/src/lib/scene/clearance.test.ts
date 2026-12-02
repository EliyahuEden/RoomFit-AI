import { describe, expect, it } from "vitest";

import { band, clearanceGrid, floorSolids } from "./clearance";
import { rectangle } from "./room";
import type { Scene } from "./types";

const room = { vertices: rectangle(4000, 3000), ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null };
const piece = (id: string, x: number, y: number, extra = {}) => ({
  id, name: id, kind: "desk" as const, width_mm: 1000, depth_mm: 1000, height_mm: 750,
  elevation_mm: 0, x_mm: x, y_mm: y, rotation_deg: 0, dimension_source: "user_confirmed" as const,
  access: [], locked: false, appearance: null, ...extra,
});
const scene = (items: object[]) =>
  ({ room, items, obstacles: [] }) as unknown as Pick<Scene, "room" | "items" | "obstacles">;

const at = (grid: ReturnType<typeof clearanceGrid>, x: number, y: number) =>
  grid.gaps[Math.floor((y - grid.originY) / grid.cell) * grid.cols + Math.floor((x - grid.originX) / grid.cell)]!;

describe("clearanceGrid", () => {
  it("measures the gap between two pieces and is zero under them", () => {
    // Two 1 m pieces with 700 mm between them (edges at 1500 and 2200).
    const grid = clearanceGrid(scene([piece("a", 1000, 1500), piece("b", 2700, 1500)]));
    expect(at(grid, 1850, 1500)).toBeGreaterThan(600);
    expect(at(grid, 1850, 1500)).toBeLessThanOrEqual(700);
    expect(at(grid, 1000, 1500)).toBe(0);
  });

  it("an empty room is widest in the middle, limited by the walls", () => {
    const grid = clearanceGrid(scene([]));
    expect(at(grid, 2000, 1500)).toBeGreaterThan(2800);
    expect(at(grid, 2000, 1500)).toBeLessThanOrEqual(3000);
    expect(at(grid, 60, 1500)).toBeLessThan(200);
  });

  it("ignores rugs and pieces high on the wall, which leave the floor free", () => {
    const solids = floorSolids(scene([
      piece("rug", 2000, 1500, { kind: "rug", height_mm: 10 }),
      piece("shelf", 2000, 1500, { elevation_mm: 1500 }),
    ]));
    expect(solids).toHaveLength(0);
  });

  it("keeps the work bounded in a large room", () => {
    const big = { ...room, vertices: rectangle(20_000, 15_000) };
    const grid = clearanceGrid({ room: big, items: [], obstacles: [] } as never);
    expect(grid.cols * grid.rows).toBeLessThanOrEqual(13_000);
  });
});

describe("band", () => {
  it("compares the gap with the walkway width", () => {
    expect(band(0, 600)).toBe("blocked");
    expect(band(500, 600)).toBe("tight");
    expect(band(800, 600)).toBe("narrow");
    expect(band(950, 600)).toBe("open");
  });
});
