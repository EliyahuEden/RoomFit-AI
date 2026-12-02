import { describe, expect, it } from "vitest";

import cases from "../../../../../contracts/opening-cases.json";
import { faceZone, presetFor } from "./access";
import { boundsOf } from "./footprint";
import { doorGeometry, endNames, openingProblem, wallInfos } from "./openings";
import { lShape, rectangle } from "./room";
import { initialState, reducer } from "./store";
import { DEFAULT_RULES, type Door, type Item, type Room, type Window } from "./types";
import { formatLength, parseLength } from "./units";

const door = (patch: Partial<Door> = {}): Door => ({
  kind: "door", id: "d", name: "Door", wall_index: 0, offset_mm: 1000, width_mm: 900,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0, ...patch,
});

const win = (patch: Partial<Window> = {}): Window => ({
  kind: "window", id: "w", name: "Window", wall_index: 0, offset_mm: 2500, width_mm: 1000,
  height_mm: 1200, sill_height_mm: 900, ...patch,
});

const room = (openings: Room["openings"] = [], vertices = rectangle(4000, 3000)): Room => ({
  vertices, ceiling_height_mm: 2600, openings, features_confirmed: false, size_estimated: false, geometry_status: null, look: null,
});

describe.each(cases)("door geometry: $name", (c) => {
  it("matches the vectors the engine is tested against", () => {
    const vertices = c.room.map(([x_mm, y_mm]) => ({ x_mm: x_mm!, y_mm: y_mm! }));
    const wall = wallInfos({ ...room(), vertices })[c.wall_index]!;
    const spec = door({
      wall_index: c.wall_index, offset_mm: c.offset_mm, width_mm: c.width_mm,
      hinge: c.hinge as Door["hinge"],
    });
    const geometry = doorGeometry(wall, spec);
    const close = (actual: number[], expected: number[]) =>
      actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 6));
    close(geometry.hinge, c.hinge_point);
    close(geometry.tip(0), c.closed_tip);
    close(geometry.tip(90), c.open_tip_90);
  });
});

describe("walls", () => {
  it("are named by side, with ends people can point at", () => {
    const walls = wallInfos(room());
    expect(walls.map((w) => w.side)).toEqual(["top", "right", "bottom", "left"]);
    expect(walls.map((w) => w.letter)).toEqual(["A", "B", "C", "D"]);
    expect(endNames(walls[0]!)).toEqual({ near: "left", far: "right" });
    expect(endNames(walls[1]!)).toEqual({ near: "top", far: "bottom" });
  });

  it("measure from the left or top end whatever the winding", () => {
    for (const vertices of [rectangle(4000, 3000).reverse(), lShape(4000, 3000, 1500, 1200, "bottom-left")]) {
      for (const wall of wallInfos(room([], vertices))) {
        expect(wall.along[0] + wall.along[1]).toBeCloseTo(1);
      }
    }
  });
});

describe("opening rules", () => {
  it("accepts openings that fit and may meet end to end", () => {
    expect(openingProblem(room([door()]), win({ offset_mm: 1900 }))).toBeNull();
  });

  it.each([
    ["past the wall's end", door({ offset_mm: 3200 }), /does not fit/],
    ["above the ceiling", door({ height_mm: 2700 }), /ceiling/],
    ["a window sill too high", win({ sill_height_mm: 1500 }), /ceiling/],
    ["overlapping", win({ offset_mm: 1899 }), /overlaps Door/],
    ["nowhere to slide", door({ id: "e", wall_index: 1, offset_mm: 100, door_type: "sliding", track_depth_mm: 80 }), /slide/],
  ])("explains %s", (_name, opening, reason) => {
    expect(openingProblem(room([door()]), opening)).toMatch(reason);
  });

  it("lets an opening be edited without clashing with itself", () => {
    expect(openingProblem(room([door()]), door({ offset_mm: 1100 }))).toBeNull();
  });
});

const unit = (patch: Partial<Item> = {}): Item => ({
  id: "a", name: "a", kind: "storage", width_mm: 1000, depth_mm: 600, height_mm: 750,
  elevation_mm: 0, x_mm: 2000, y_mm: 1500, rotation_deg: 0,
  dimension_source: "user_confirmed", access: [], locked: false, appearance: null, shopping: null, ...patch,
});

describe("access zones", () => {
  // The same face directions the engine uses: front is +y at rotation 0.
  it.each([
    [0, "front", { minX: 1500, minY: 1800, maxX: 2500, maxY: 2300 }],
    [0, "back", { minX: 1500, minY: 700, maxX: 2500, maxY: 1200 }],
    [0, "left", { minX: 1000, minY: 1200, maxX: 1500, maxY: 1800 }],
    [0, "right", { minX: 2500, minY: 1200, maxX: 3000, maxY: 1800 }],
    [90, "front", { minX: 1200, minY: 1000, maxX: 1700, maxY: 2000 }],
    [180, "front", { minX: 1500, minY: 700, maxX: 2500, maxY: 1200 }],
    [270, "left", { minX: 1700, minY: 2000, maxX: 2300, maxY: 2500 }],
  ] as const)("at %i degrees the %s zone is in the right place", (rotation_deg, face, expected) => {
    expect(boundsOf(faceZone(unit({ rotation_deg }), face, 500))).toEqual(expected);
  });

  it("recognises presets regardless of side order", () => {
    expect(presetFor(["right", "left"])?.value).toBe("either-side");
    expect(presetFor(["front", "back"])).toBeUndefined();
  });
});

describe("half-millimetre positions", () => {
  it("display and re-read without drift", () => {
    for (const u of ["mm", "cm", "m"] as const) {
      for (let mm = 0.5; mm < 5000; mm += 7.5) {
        expect(parseLength(formatLength(mm, u), u, 0.5)).toEqual({ ok: true, mm });
      }
    }
  });

  it("are refused for sizes", () => {
    expect(parseLength("80.05", "cm").ok).toBe(false);
  });
});

describe("room feature history", () => {
  const start = initialState(
    { schema_version: 3, display_unit: "cm", room: room(), items: [], obstacles: [], rules: { ...DEFAULT_RULES }, budget: null },
    1,
  );

  it("undoes openings, confirmation and preferences one step at a time", () => {
    let state = reducer(start, { type: "setOpenings", openings: [door()] });
    state = reducer(state, { type: "setFeaturesConfirmed", confirmed: true });
    state = reducer(state, { type: "setRules", rules: { ...DEFAULT_RULES, walkway_width_mm: null } });
    expect(state.past).toHaveLength(3);
    state = reducer(reducer(reducer(state, { type: "undo" }), { type: "undo" }), { type: "undo" });
    expect(state.present).toEqual(start.present);
  });

  it("records nothing when a value does not change, or during a drag", () => {
    expect(reducer(start, { type: "setFeaturesConfirmed", confirmed: false })).toBe(start);
    expect(reducer(start, { type: "setObstacles", obstacles: [] })).toBe(start);
    const dragging = reducer(start, { type: "gestureBegin" });
    expect(reducer(dragging, { type: "setOpenings", openings: [door()] })).toBe(dragging);
  });
});
