import { describe, expect, it } from "vitest";

import { footprint, walls } from "./footprint";
import { wallInfos, wallLetter } from "./openings";
import { leavesRoom } from "./quickfit";
import { rectangle, lShape } from "./room";
import {
  addNiche,
  deleteCorner,
  insertCorner,
  moveCorner,
  moveWall,
  narrowestAcross,
  outlineProblem,
  setWallLength,
} from "./roomEdit";
import { DEFAULT_RULES, type Door, type Item, type Point, type Scene, type Window } from "./types";

const P = (...pairs: [number, number][]): Point[] => pairs.map(([x_mm, y_mm]) => ({ x_mm, y_mm }));

const door = (patch: Partial<Door> = {}): Door => ({
  kind: "door", id: "d", name: "Door", wall_index: 2, offset_mm: 500, width_mm: 800,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0, ...patch,
});
const win = (patch: Partial<Window> = {}): Window => ({
  kind: "window", id: "w", name: "Window", wall_index: 0, offset_mm: 2600, width_mm: 1000,
  height_mm: 1200, sill_height_mm: 900, ...patch,
});
const item = (patch: Partial<Item> = {}): Item => ({
  id: "a", name: "Wardrobe", kind: "wardrobe", width_mm: 780, depth_mm: 600, height_mm: 2000,
  x_mm: 2000, y_mm: 2000, rotation_deg: 0, dimension_source: "user_confirmed", elevation_mm: 0,
  access: [], locked: false, appearance: null, shopping: null, ...patch,
});
const scene = (vertices = rectangle(4000, 3500), openings: Scene["room"]["openings"] = [], items: Item[] = []): Scene => ({
  schema_version: 3, display_unit: "cm",
  room: { vertices, ceiling_height_mm: 2600, openings, features_confirmed: false, size_estimated: false, geometry_status: null, look: null },
  items, obstacles: [], rules: { ...DEFAULT_RULES }, budget: null,
});

describe("outline rules (mirroring the API)", () => {
  it("accepts rectangles, L-shapes, angled walls, triangles and niches", () => {
    expect(outlineProblem(rectangle(4000, 3000))).toBeNull();
    expect(outlineProblem(lShape(4000, 3000, 1500, 1200, "top-right"))).toBeNull();
    expect(outlineProblem(P([0, 0], [4000, 0], [3500, 3000], [0, 3000]))).toBeNull();
    expect(outlineProblem(P([0, 0], [4000, 0], [0, 3000]))).toBeNull();
  });

  it("refuses what the API refuses, with the same reasons", () => {
    expect(outlineProblem(P([0, 0], [4000, 0]))).toMatch(/between 3 and 64/);
    expect(outlineProblem(P([0, 0], [200, 0], [200, 3000], [0, 3000]))).toMatch(/30 cm across/);
    expect(outlineProblem(P([0, 0], [4000, 0], [4000, 50], [4050, 50], [4050, 3000], [0, 3000]))).toMatch(/10 cm long/);
    expect(outlineProblem(P([0, 0], [2000, 5], [4000, 0], [4000, 3000], [0, 3000]))).toMatch(/turn at every corner/);
    expect(outlineProblem(P([0, 0], [4000, 3000], [4000, 0], [0, 3000]))).toMatch(/cross or touch/);
  });

  it("measures the narrowest way across in any direction", () => {
    expect(narrowestAcross([[0, 0], [4000, 0], [4000, 3000], [0, 3000]])).toBe(3000);
    // A long thin room turned 45°.
    const thin: [number, number][] = [[0, 2000], [2000, 0], [2200, 200], [200, 2200]];
    expect(narrowestAcross(thin)).toBeCloseTo(Math.hypot(200, 200));
  });

  it("names walls past Z", () => {
    expect(wallLetter(0)).toBe("A");
    expect(wallLetter(25)).toBe("Z");
    expect(wallLetter(26)).toBe("AA");
    expect(wallLetter(27)).toBe("AB");
  });
});

describe("the brief's example: a 400 x 350 room with an 80 x 60 niche in the top wall", () => {
  it("cuts the niche, shifts everything so nothing is negative, and keeps the window", () => {
    const start = scene(rectangle(4000, 3500), [win()], [item({ x_mm: 1000, y_mm: 2500 })]);
    const { scene: next, problems } = addNiche(start, 0, 2000, 800, 600);
    expect(problems).toEqual([]);
    expect(next.room.vertices).toEqual(
      P([0, 600], [1600, 600], [1600, 0], [2400, 0], [2400, 600], [4000, 600], [4000, 4100], [0, 4100]),
    );
    // The window was right of the niche: it is now on the wall's last part, same place.
    const window = next.room.openings[0]!;
    expect(window.wall_index).toBe(4);
    const wall = wallInfos(next.room)[4]!;
    expect(wall.near).toEqual([2400, 600]);
    expect(window.offset_mm).toBe(200);
    // Furniture moved down with the room, so it is still in the same place in it.
    expect(next.items[0]).toMatchObject({ x_mm: 1000, y_mm: 3100 });
  });

  it("a wardrobe fits in the niche", () => {
    const { scene: next } = addNiche(scene(), 0, 2000, 800, 600);
    const wardrobe = item({ x_mm: 2000, y_mm: 300 });
    expect(leavesRoom(next, footprint(wardrobe))).toBe(false);
    expect(leavesRoom(next, footprint({ ...wardrobe, x_mm: 1500 }))).toBe(true);
  });

  it("refuses a niche over a door, or too near a corner", () => {
    const blocked = addNiche(scene(rectangle(4000, 3500), [win({ offset_mm: 1800 })]), 0, 2000, 800, 600);
    expect(blocked.problems.join()).toMatch(/Window is in the way/);
    expect(addNiche(scene(), 0, 420, 800, 600).problems.join()).toMatch(/at least 10 cm of wall/);
  });

  it("builds a box into the room with a negative depth", () => {
    const { scene: next, problems } = addNiche(scene(), 1, 1750, 600, -400);
    expect(problems).toEqual([]);
    expect(next.room.vertices).toContainEqual({ x_mm: 3600, y_mm: 1450 });
  });
});

describe("moving walls and corners", () => {
  it("moves a wall and keeps the corners square", () => {
    const start = scene(rectangle(4000, 3500), [door({ wall_index: 1, offset_mm: 1000 })]);
    // Wall B is the right wall; moving it 500 mm inward makes the room 3.5 m wide.
    const { scene: next, problems } = moveWall(start, 1, 500);
    expect(problems).toEqual([]);
    expect(next.room.vertices).toEqual(rectangle(3500, 3500));
    expect(next.room.openings[0]).toMatchObject({ wall_index: 1, offset_mm: 1000 });
  });

  it("keeps a door where it is when its wall gets longer at the near end", () => {
    // Moving the top wall up 500 mm lengthens the left wall, whose near end is the top.
    const start = scene(rectangle(4000, 3500), [door({ wall_index: 3, offset_mm: 1000 })]);
    const { scene: next } = moveWall(start, 0, -500);
    expect(next.room.vertices).toEqual(rectangle(4000, 4000));
    // The door stays 1000 mm from the old top, now 1500 mm from the new one.
    expect(next.room.openings[0]).toMatchObject({ wall_index: 3, offset_mm: 1500 });
  });

  it("refuses a wall move that leaves a door without wall", () => {
    const start = scene(rectangle(4000, 3500), [door({ wall_index: 0, offset_mm: 3000 })]);
    const { problems } = moveWall(start, 1, 500);
    expect(problems.join()).toMatch(/Door: It does not fit/);
  });

  it("moves a corner to make an angled wall, and reports furniture left outside", () => {
    const start = scene(rectangle(4000, 3500), [], [item({ x_mm: 3600, y_mm: 3100 })]);
    const { scene: next, problems, outside } = moveCorner(start, 2, [3000, 3500]);
    expect(problems).toEqual([]);
    expect(walls(next.room)[1]!.lengthMm).toBeCloseTo(Math.hypot(1000, 3500));
    expect(outside).toEqual(["Wardrobe"]);
  });

  it("adds and removes a corner, carrying doors to the right part of the wall", () => {
    const start = scene(rectangle(4000, 3500), [win({ offset_mm: 2600 }), door({ wall_index: 2 })]);
    const added = insertCorner(start, 0, 2000);
    // A new corner is straight until it is dragged.
    expect(added.problems.join()).toMatch(/turn at every corner/);
    const pulled = moveCorner(added.scene, 1, [2000, 0 + 0]);
    expect(pulled.scene.room.openings.find((o) => o.id === "w")).toMatchObject({ wall_index: 1, offset_mm: 600 });
    expect(pulled.scene.room.openings.find((o) => o.id === "d")).toMatchObject({ wall_index: 3 });
    const removed = deleteCorner(added.scene, 1);
    expect(removed.scene.room.vertices).toEqual(rectangle(4000, 3500));
    expect(removed.scene.room.openings.find((o) => o.id === "w")).toMatchObject({ wall_index: 0, offset_mm: 2600 });
    expect(removed.scene.room.openings.find((o) => o.id === "d")).toMatchObject({ wall_index: 2, offset_mm: 500 });
  });

  it("won't remove a corner from a triangle", () => {
    expect(deleteCorner(scene(P([0, 0], [4000, 0], [0, 3000])), 1).problems).toEqual(["A room needs at least 3 corners."]);
  });

  it("sets a wall's exact length by moving the next wall", () => {
    const { scene: next, problems } = setWallLength(scene(), 0, 4500);
    expect(problems).toEqual([]);
    expect(next.room.vertices).toEqual(rectangle(4500, 3500));
    // Works on an angled room too: the top wall of a room with a slanted right wall.
    const angled = scene(P([0, 0], [4000, 0], [3000, 3000], [0, 3000]));
    const longer = setWallLength(angled, 0, 4300);
    expect(walls(longer.scene.room)[0]!.lengthMm).toBeCloseTo(4300, 0);
  });
});
