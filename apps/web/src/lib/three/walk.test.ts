import { describe, expect, it } from "vitest";

import { rectangle } from "../scene/room";
import type { Door, Item, Room } from "../scene/types";
import { BODY_MM, canStand, step, walkable, walkStart } from "./walk";

const door: Door = {
  kind: "door", id: "d", name: "Door", wall_index: 0, offset_mm: 1000, width_mm: 900,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0,
};
const room = (openings: Room["openings"] = []): Room => ({
  vertices: rectangle(4000, 3000), ceiling_height_mm: 2600, openings,
  features_confirmed: false, size_estimated: false, geometry_status: null, look: null,
});
const piece = (patch: Partial<Item>): Item => ({
  id: "p", name: "Wardrobe", kind: "wardrobe", x_mm: 2000, y_mm: 1500, width_mm: 1000, depth_mm: 600,
  height_mm: 2000, rotation_deg: 0, ...patch,
} as Item);

describe("walking through a room", () => {
  it("keeps a body's width from every wall", () => {
    const world = walkable(room(), [], []);
    expect(canStand(world, [2000, 1500])).toBe(true);
    expect(canStand(world, [BODY_MM - 10, 1500])).toBe(false);
    expect(canStand(world, [-100, 1500])).toBe(false);
  });

  it("never steps through a wall: it stops at the wall, sliding along it", () => {
    const world = walkable(room(), [], []);
    const end = step(world, [2000, 1500], [5000, 1800]);
    expect(end[0]).toBeLessThan(4000 - BODY_MM + 1);
    expect(end[0]).toBeGreaterThan(4000 - BODY_MM - 60);
    expect(end[1]).toBeGreaterThan(1500); // slid along the wall
  });

  it("can't walk into furniture, even turned, but can walk on a rug", () => {
    const wardrobe = piece({ rotation_deg: 90 });
    const rug = piece({ id: "r", kind: "rug", name: "Rug", x_mm: 1000, y_mm: 1500, width_mm: 1200 });
    const world = walkable(room(), [wardrobe, rug], []);
    expect(canStand(world, [2000, 1500])).toBe(false);
    // Turned 90°, the wardrobe is 600 wide in x, 1000 deep in y.
    expect(canStand(world, [2000 + 300 + BODY_MM, 1500])).toBe(true);
    expect(canStand(world, [2000, 1500 + 450])).toBe(false);
    expect(canStand(world, [1000, 1500])).toBe(true);
    const end = step(world, [800, 1500], [3200, 1500]);
    expect(end[0]).toBeLessThan(2000 - 300);
  });

  it("starts just inside the door, facing into the room", () => {
    const start = walkStart(walkable(room([door]), [], []), room([door]));
    expect(start).not.toBeNull();
    expect(start!.at[0]).toBeCloseTo(1450);
    expect(Math.hypot(Math.cos(start!.heading), Math.sin(start!.heading))).toBeCloseTo(1);
    expect(canStand(walkable(room(), [], []), start!.at)).toBe(true);
  });

  it("has nowhere to start when furniture fills the room", () => {
    const full = piece({ width_mm: 4000, depth_mm: 3000 });
    expect(walkStart(walkable(room(), [full], []), room())).toBeNull();
  });
});
