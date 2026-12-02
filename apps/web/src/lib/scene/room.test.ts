import { describe, expect, it } from "vitest";

import { wallInfos } from "./openings";
import {
  describeOutline,
  lShape,
  outlineOf,
  rectangle,
  roomEditProblems,
  shapeProblem,
  type NotchCorner,
} from "./room";
import { initialState, reducer } from "./store";
import { DEFAULT_RULES, type Door, type Room, type Scene } from "./types";

const CORNERS: NotchCorner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

describe("reading a room's measurements back", () => {
  it("recognises rectangles", () => {
    expect(describeOutline(rectangle(4000, 3000))).toEqual({
      shape: "rectangle", width: 4000, depth: 3000,
    });
  });

  it.each(CORNERS)("recognises an L-shape cut at the %s", (corner) => {
    expect(describeOutline(lShape(4000, 3000, 1500, 1200, corner))).toEqual({
      shape: "l", width: 4000, depth: 3000, notchWidth: 1500, notchDepth: 1200, corner,
    });
  });

  it("refuses outlines it did not build, rather than guessing", () => {
    expect(describeOutline(rectangle(4000, 3000).reverse())).toBeNull();
    expect(describeOutline(lShape(4000, 3000, 1500, 1200, "top-left").reverse())).toBeNull();
  });

  it.each(CORNERS)("keeps every wall in place when resized (%s cut)", (corner) => {
    const before = wallInfos({ vertices: lShape(4000, 3000, 1500, 1200, corner), ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null });
    const after = wallInfos({
      vertices: outlineOf({ shape: "l", width: 5000, depth: 3500, notchWidth: 1000, notchDepth: 900, corner }),
      ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null,
    });
    expect(after.map((w) => w.side)).toEqual(before.map((w) => w.side));
  });
});

describe("checking measurements", () => {
  it("rejects walls that are too short and cut-outs that leave too little room", () => {
    expect(shapeProblem({ shape: "rectangle", width: 200, depth: 3000 })).toMatch(/30 cm/);
    expect(
      shapeProblem({ shape: "l", width: 4000, depth: 3000, notchWidth: 3800, notchDepth: 1000, corner: "top-right" }),
    ).toMatch(/cut-out/);
    expect(shapeProblem({ shape: "rectangle", width: 4000, depth: 3000 })).toBeNull();
  });
});

const door = (patch: Partial<Door> = {}): Door => ({
  kind: "door", id: "d", name: "Door 1", wall_index: 0, offset_mm: 3000, width_mm: 900,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0, ...patch,
});

const room = (openings = [door()]): Room => ({
  vertices: rectangle(4000, 3000), ceiling_height_mm: 2600, openings, features_confirmed: true, size_estimated: false, geometry_status: null, look: null,
});

describe("what a room edit would break", () => {
  it("names openings that no longer fit their wall", () => {
    expect(roomEditProblems(room(), rectangle(3500, 3000), 2600)).toEqual([
      "Door 1: It does not fit on that wall at that distance.",
    ]);
    expect(roomEditProblems(room(), rectangle(3900, 3000), 2600)).toEqual([]);
  });

  it("names openings taller than a lowered ceiling", () => {
    expect(roomEditProblems(room(), rectangle(4000, 3000), 1900)).toEqual([
      "Door 1: It reaches above the ceiling.",
    ]);
  });
});

describe("applying a room edit", () => {
  const scene = (): Scene => ({
    schema_version: 3, display_unit: "cm", room: room(), items: [], obstacles: [],
    rules: { ...DEFAULT_RULES }, budget: null,
  });

  it("changes only the measurements, asks for re-confirmation, and can be undone", () => {
    const start = initialState(scene(), 1);

    const edited = reducer(start, { type: "setRoom", vertices: rectangle(4200, 3100), ceiling_height_mm: 2500 });

    expect(edited.present.room.vertices).toEqual(rectangle(4200, 3100));
    expect(edited.present.room.ceiling_height_mm).toBe(2500);
    expect(edited.present.room.openings).toEqual(start.present.room.openings);
    expect(edited.present.room.features_confirmed).toBe(false);
    expect(reducer(edited, { type: "undo" }).present).toEqual(start.present);
  });
});
