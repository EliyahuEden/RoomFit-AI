import { describe, expect, it } from "vitest";

import { footprint } from "./footprint";
import {
  edgeHandles,
  nearestWall,
  openingFromTemplate,
  resizeOpening,
  resizeToward,
  rotationStep,
  rotationToward,
  slideOpening,
  snapAngle,
} from "./manipulate";
import { openingProblem, wallInfos } from "./openings";
import { convexOverlap, leavesRoom, quickFit } from "./quickfit";
import { lShape, rectangle } from "./room";
import { snapWithGuides } from "./snap";
import { initialState, reducer } from "./store";
import { DEFAULT_RULES, type Door, type Item, type Room, type Scene } from "./types";

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id, name: id, kind: "desk", width_mm: 1000, depth_mm: 600, height_mm: 750, x_mm: 2000,
  y_mm: 1500, rotation_deg: 0, dimension_source: "user_confirmed", elevation_mm: 0, access: [],
  locked: false, appearance: null, shopping: null, ...patch,
});

const room = (openings: Room["openings"] = [], vertices = rectangle(4000, 3000)): Room => ({
  vertices, ceiling_height_mm: 2600, openings, features_confirmed: false, size_estimated: false, geometry_status: null, look: null,
});

const scene = (items: Item[], r: Room = room()): Scene => ({
  schema_version: 3, display_unit: "cm", room: r, items, obstacles: [],
  rules: { ...DEFAULT_RULES }, budget: null,
});

const door = (patch: Partial<Door> = {}): Door => ({
  kind: "door", id: "d", name: "Door", wall_index: 0, offset_mm: 1000, width_mm: 800,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0, ...patch,
});

describe("turning with the handle", () => {
  it("faces the front towards the pointer", () => {
    expect(rotationToward([0, 0], [0, 100])).toBe(0); // front faces down the plan at 0°
    expect(rotationToward([0, 0], [-100, 0])).toBe(90); // clockwise on the plan
    expect(rotationToward([0, 0], [0, -100])).toBe(180);
    expect(rotationToward([0, 0], [100, 0])).toBe(270);
  });

  it("matches the footprint: the front edge ends up nearest the pointer", () => {
    const rotation_deg = rotationToward([2000, 1500], [2600, 2100]);
    const corners = footprint(item("a", { rotation_deg }));
    const front = [(corners[2]![0] + corners[3]![0]) / 2, (corners[2]![1] + corners[3]![1]) / 2];
    const back = [(corners[0]![0] + corners[1]![0]) / 2, (corners[0]![1] + corners[1]![1]) / 2];
    const distance = (p: number[]) => Math.hypot(p[0]! - 2600, p[1]! - 2100);
    expect(distance(front)).toBeLessThan(distance(back));
  });

  it("snaps to 15°, 45° or 90° steps, or turns freely with Alt", () => {
    expect(snapAngle(52, 15)).toBe(45);
    expect(snapAngle(53, 15)).toBe(60);
    expect(snapAngle(68, 45)).toBe(90);
    expect(snapAngle(359, 90)).toBe(0);
    expect(snapAngle(-10, 15)).toBe(345);
    const keys = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
    expect(rotationStep(keys)).toBe(15);
    expect(rotationStep({ ...keys, shiftKey: true })).toBe(45);
    expect(rotationStep({ ...keys, ctrlKey: true })).toBe(90);
    expect(rotationStep({ ...keys, altKey: true })).toBe(1);
  });
});

describe("resizing from an edge", () => {
  it("keeps the opposite edge where it was", () => {
    const desk = item("a");
    const patch = resizeToward(desk, "right", [2700, 1500], 10);
    expect(patch.width_mm).toBe(1200);
    expect(patch.x_mm - patch.width_mm / 2).toBe(desk.x_mm - desk.width_mm / 2);
    expect(patch.depth_mm).toBe(600);
  });

  it("follows the item's own axes when it is turned", () => {
    const desk = item("a", { rotation_deg: 90 }); // its front now faces left
    const front = edgeHandles(desk).front;
    expect(front[0]).toBeCloseTo(1700);
    const patch = resizeToward(desk, "front", [1500, 1500], 10);
    expect(patch.depth_mm).toBe(800);
    // The back edge (at x = 2300) stays put.
    expect(patch.x_mm + patch.depth_mm / 2).toBeCloseTo(2300);
  });

  it("rounds to the step and never goes below the smallest size", () => {
    expect(resizeToward(item("a"), "right", [2713, 1500], 10).width_mm).toBe(1210);
    expect(resizeToward(item("a"), "right", [1000, 1500], 10).width_mm).toBe(10);
  });
});

describe("doors and windows on walls", () => {
  it("finds the nearest wall within reach", () => {
    expect(nearestWall(room(), [2000, 30])?.letter).toBe("A");
    expect(nearestWall(room(), [3950, 1500])?.letter).toBe("B");
    expect(nearestWall(room(), [2000, 1500], 400)).toBeNull();
  });

  it("slides along its wall, kept on the wall, and hops to a nearer one", () => {
    const r = room([door()]);
    const slid = slideOpening(r, door(), [2500, 10], 400, 10, 400);
    expect(slid).toMatchObject({ wall_index: 0, offset_mm: 2100 });
    const clamped = slideOpening(r, door(), [3990, 10], 0, 10, 400);
    expect(clamped.offset_mm).toBe(3200); // 4000 wall minus the 800 door
    const hopped = slideOpening(r, door(), [3990, 1500], 400, 10, 400);
    expect(hopped.wall_index).toBe(1);
    expect(hopped.offset_mm).toBe(1100);
  });

  it("changes width from either end", () => {
    const r = room([door()]);
    expect(resizeOpening(r, door(), "far", [2000, 0], 10)).toMatchObject({ offset_mm: 1000, width_mm: 1000 });
    expect(resizeOpening(r, door(), "near", [900, 0], 10)).toMatchObject({ offset_mm: 900, width_mm: 900 });
    // Never narrower than the smallest opening.
    expect(resizeOpening(r, door(), "far", [1000, 0], 10).width_mm).toBe(100);
  });

  it("drops a template centred on the pointer, and the usual checks apply", () => {
    const r = room([door()]);
    const wall = wallInfos(r)[2]!;
    const placed = openingFromTemplate("window", r, wall, 2000);
    expect(placed).toMatchObject({ kind: "window", wall_index: 2, width_mm: 1200, offset_mm: 1400 });
    expect(openingProblem(r, placed)).toBeNull();
    const clash = openingFromTemplate("door", r, wallInfos(r)[0]!, 1400);
    expect(openingProblem(r, clash)).toMatch(/overlaps Door/);
  });
});

describe("quick check while dragging", () => {
  it("finds overlaps between turned pieces", () => {
    const a = item("a");
    const b = item("b", { x_mm: 2900, rotation_deg: 45 });
    expect(convexOverlap(footprint(a), footprint(b))).toBe(true);
    expect(quickFit(scene([a, b]), "a").overlaps).toEqual(["b"]);
    const far = item("b", { x_mm: 3500, rotation_deg: 45 });
    expect(quickFit(scene([a, far]), "a").overlaps).toEqual([]);
  });

  it("treats touching edges as fine, and ignores rugs and pieces at other heights", () => {
    const a = item("a");
    const touching = item("b", { x_mm: 3000 });
    const shelf = item("c", { elevation_mm: 1600 });
    const rug = item("d", { kind: "rug", height_mm: 10 });
    expect(quickFit(scene([a, touching, shelf, rug]), "a").overlaps).toEqual([]);
  });

  it("notices leaving the room, including into an L-shape's corner", () => {
    expect(quickFit(scene([item("a", { x_mm: 500 })]), "a").outside).toBe(false); // flush with the wall
    expect(quickFit(scene([item("a", { x_mm: 400 })]), "a").outside).toBe(true);
    const l = room([], lShape(4000, 3000, 1500, 1200, "top-right"));
    const corners = footprint(item("a", { x_mm: 2700, y_mm: 1300 }));
    expect(leavesRoom({ room: l }, corners)).toBe(true);
  });
});

describe("snap guides", () => {
  it("say which wall line a piece snapped to", () => {
    const desk = item("a");
    const { x_mm, guides } = snapWithGuides(scene([desk]), desk, 520, 1500, { gridMm: 50, thresholdMm: 40 });
    expect(x_mm).toBe(500);
    expect(guides).toContainEqual(expect.objectContaining({ axis: "x", at: 0 }));
  });
});

describe("drag history", () => {
  it("records a turn or a resize as one undo step", () => {
    let state = initialState(scene([item("a")]), 1);
    state = reducer(state, { type: "gestureBegin" });
    for (const rotation_deg of [15, 30, 45]) {
      state = reducer(state, { type: "gestureMove", id: "a", patch: { rotation_deg } });
    }
    state = reducer(state, { type: "gestureEnd" });
    expect(state.past).toHaveLength(1);
    expect(state.present.items[0]!.rotation_deg).toBe(45);
    expect(reducer(state, { type: "undo" }).present.items[0]!.rotation_deg).toBe(0);
  });

  it("moves a door during a drag and restores it when cancelled", () => {
    let state = initialState(scene([], room([door()])), 1);
    state = reducer(state, { type: "gestureBegin" });
    state = reducer(state, { type: "gestureOpenings", openings: [door({ offset_mm: 2000 })] });
    expect(state.present.room.openings[0]!.offset_mm).toBe(2000);
    expect(reducer(state, { type: "gestureCancel" }).present.room.openings[0]!.offset_mm).toBe(1000);
    const done = reducer(state, { type: "gestureEnd" });
    expect(done.past).toHaveLength(1);
  });

  it("ignores door drags outside a gesture", () => {
    const state = initialState(scene([], room([door()])), 1);
    expect(reducer(state, { type: "gestureOpenings", openings: [] })).toBe(state);
  });
});
