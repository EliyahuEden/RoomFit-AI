import { describe, expect, it } from "vitest";

import { itemBounds } from "./footprint";
import { gapsAround } from "./gaps";
import { findSpot } from "./placement";
import { lShape, rectangle } from "./room";
import { snapPosition } from "./snap";
import { HISTORY_LIMIT, initialState, isDirty, reducer, type EditorState } from "./store";
import { DEFAULT_RULES, type Item, type Scene } from "./types";
import { formatLength, parseLength, parseLengthInRange } from "./units";

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id,
  name: id,
  kind: "desk",
  width_mm: 1000,
  depth_mm: 600,
  height_mm: 750,
  x_mm: 2000,
  y_mm: 1500,
  rotation_deg: 0,
  dimension_source: "user_confirmed",
  elevation_mm: 0,
  access: [],
  locked: false,
  appearance: null,
  shopping: null,
  ...patch,
});

const emptyRoom = (vertices = rectangle(4000, 3000)) => ({
  vertices,
  ceiling_height_mm: 2600,
  openings: [],
  features_confirmed: false, size_estimated: false, geometry_status: null, look: null,
});

const scene = (...items: Item[]): Scene => ({
  schema_version: 3,
  display_unit: "cm",
  room: emptyRoom(),
  items,
  obstacles: [],
  rules: { ...DEFAULT_RULES },
  budget: null,
});

describe("units", () => {
  it.each([
    ["140", "cm", 1400],
    ["140.5", "cm", 1405],
    ["140,5", "cm", 1405],
    [" 1.405 ", "m", 1405],
    ["1405", "mm", 1405],
    [".5", "m", 500],
    ["4.1", "m", 4100],
    ["-20", "cm", -200],
  ] as const)("reads %j %s as %i mm", (text, unit, mm) => {
    expect(parseLength(text, unit)).toEqual({ ok: true, mm });
  });

  it.each(["", "abc", "1,000.5", "1e3", "12cm", "Infinity"])("rejects %j", (text) => {
    expect(parseLength(text, "cm").ok).toBe(false);
  });

  it("refuses to round away sub-millimetre input", () => {
    expect(parseLength("140.55", "cm").ok).toBe(false);
    expect(parseLength("12.5", "mm").ok).toBe(false);
  });

  it("round-trips every unit without drift", () => {
    for (const unit of ["mm", "cm", "m"] as const) {
      for (let mm = 0; mm <= 20_000; mm += 7) {
        expect(parseLength(formatLength(mm, unit), unit)).toEqual({ ok: true, mm });
      }
    }
  });

  it("explains range errors in the display unit", () => {
    expect(parseLengthInRange("5", "m", { min: 1500, max: 4000 })).toEqual({
      ok: false,
      reason: "Use 1.5 to 4 m.",
    });
  });
});

describe("undo history", () => {
  const start = () => initialState(scene(item("a")), 1);
  const x = (state: EditorState) => state.present.items[0]!.x_mm;

  it("records a whole drag as one step", () => {
    let state = reducer(start(), { type: "gestureBegin" });
    for (const x_mm of [2010, 2050, 2200]) {
      state = reducer(state, { type: "gestureMove", id: "a", x_mm, y_mm: 1500 });
    }
    state = reducer(state, { type: "gestureEnd" });

    expect(state.past).toHaveLength(1);
    expect(x(reducer(state, { type: "undo" }))).toBe(2000);
  });

  it("records nothing for a click that did not move", () => {
    let state = reducer(start(), { type: "gestureBegin" });
    state = reducer(state, { type: "gestureMove", id: "a", x_mm: 2000, y_mm: 1500 });
    state = reducer(state, { type: "gestureEnd" });
    expect(state.past).toHaveLength(0);
    expect(isDirty(state)).toBe(false);
  });

  it("restores the scene when a drag is cancelled", () => {
    let state = reducer(start(), { type: "gestureBegin" });
    state = reducer(state, { type: "gestureMove", id: "a", x_mm: 3000, y_mm: 1500 });
    state = reducer(state, { type: "gestureCancel" });
    expect(x(state)).toBe(2000);
    expect(state.past).toHaveLength(0);
  });

  it("ignores undo and delete during a drag", () => {
    let state = reducer(start(), { type: "update", id: "a", patch: { x_mm: 2100 } });
    state = reducer(state, { type: "gestureBegin" });
    expect(reducer(state, { type: "undo" })).toBe(state);
    expect(reducer(state, { type: "remove", id: "a" })).toBe(state);
  });

  it("undoes and redoes add, update and remove; a new edit drops redo", () => {
    let state = start();
    state = reducer(state, { type: "add", item: item("b") });
    state = reducer(state, { type: "update", id: "b", patch: { rotation_deg: 90 } });
    state = reducer(state, { type: "remove", id: "a" });

    state = reducer(reducer(reducer(state, { type: "undo" }), { type: "undo" }), { type: "undo" });
    expect(state.present).toEqual(scene(item("a")));
    expect(isDirty(state)).toBe(false);

    state = reducer(state, { type: "redo" });
    expect(state.present.items).toHaveLength(2);
    state = reducer(state, { type: "update", id: "a", patch: { x_mm: 100 } });
    expect(state.future).toHaveLength(0);
  });

  it("ignores edits that change nothing", () => {
    const state = start();
    expect(reducer(state, { type: "update", id: "a", patch: { x_mm: 2000 } })).toBe(state);
    expect(reducer(state, { type: "remove", id: "missing" })).toBe(state);
  });

  it("keeps the display unit through undo", () => {
    let state = reducer(start(), { type: "update", id: "a", patch: { x_mm: 2100 } });
    state = reducer(state, { type: "setUnit", unit: "m" });
    expect(reducer(state, { type: "undo" }).present.display_unit).toBe("m");
  });

  it("stays dirty when the user edits while a save is in flight", () => {
    const edited = reducer(start(), { type: "update", id: "a", patch: { x_mm: 2100 } });
    const later = reducer(edited, { type: "update", id: "a", patch: { x_mm: 2200 } });
    const saved = reducer(later, { type: "saved", scene: edited.present, revision: 2 });
    expect(x(saved)).toBe(2200);
    expect(saved.revision).toBe(2);
    expect(isDirty(saved)).toBe(true);
  });

  it("treats a server copy with different key order as clean", () => {
    const state = start();
    const reordered = Object.fromEntries(Object.entries(state.present).reverse()) as Scene;
    expect(isDirty(reducer(state, { type: "saved", scene: reordered, revision: 2 }))).toBe(false);
  });

  it("caps history", () => {
    let state = start();
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) {
      state = reducer(state, { type: "update", id: "a", patch: { x_mm: 2000 + i } });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe("snapping", () => {
  const options = { gridMm: 50, thresholdMm: 60 };

  it("pulls an item flush to a wall", () => {
    const desk = item("a");
    expect(snapPosition(scene(desk), desk, 537, 331, options)).toEqual({
      x_mm: 500,
      y_mm: 300,
    });
  });

  it("pulls an item flush against a neighbour", () => {
    const a = item("a", { x_mm: 500, y_mm: 300 });
    const b = item("b");
    expect(snapPosition(scene(a, b), b, 1535, 310, options)).toEqual({
      x_mm: 1500,
      y_mm: 300,
    });
  });

  it("falls back to the grid, aligning the item's edge", () => {
    const desk = item("a", { width_mm: 830 });
    const spot = snapPosition(scene(desk), desk, 1987, 1523, options);
    expect(itemBounds({ ...desk, ...spot }).minX % 50).toBe(0);
  });

  it.each([801, 603, 11])("sits an odd-width (%i mm) item exactly on a wall", (width) => {
    const odd = item("a", { width_mm: width, depth_mm: width });
    const spot = snapPosition(scene(odd), odd, width / 2 + 20, width / 2 + 20, options);
    expect(itemBounds({ ...odd, ...spot }).minX).toBe(0);
    expect(itemBounds({ ...odd, ...spot }).minY).toBe(0);
  });

  it("rounds a tilted item away from the wall, to a half millimetre", () => {
    const tilted = item("a", { rotation_deg: 30 });
    const spot = snapPosition(scene(tilted), tilted, 580, 520, options);
    const box = itemBounds({ ...tilted, ...spot });
    expect(spot.x_mm * 2).toBe(Math.round(spot.x_mm * 2));
    expect(box.minX).toBeGreaterThanOrEqual(0);
    expect(box.minX).toBeLessThan(0.5);
  });

  it("is attracted by obstacles but not by rugs", () => {
    const desk = item("a");
    const rug = item("r", { kind: "rug", height_mm: 10, x_mm: 1500, y_mm: 1500 });
    const column = {
      id: "c", name: "Column", kind: "column" as const, width_mm: 200, depth_mm: 600,
      height_mm: 2600, elevation_mm: 0, x_mm: 2000, y_mm: 300, rotation_deg: 0,
    };
    // Rug edges are at x=1000 and 2000; the column's right edge is at 2100.
    expect(snapPosition(scene(desk, rug), desk, 2530, 1500, options).x_mm).toBe(2550 - 0);
    const withColumn = { ...scene(desk), obstacles: [column] };
    expect(snapPosition(withColumn, desk, 2630, 300, options).x_mm).toBe(2600);
  });

  it.each([801, 603, 11])("never pushes an odd-width (%i mm) item through a wall", (width) => {
    const odd = item("a", { width_mm: width, depth_mm: width });
    // Both pointers are slightly past a corner of the room, within snapping range.
    for (const [x, y] of [
      [width / 2 + 20, width / 2 - 20],
      [4000 - width / 2 + 20, 3000 - width / 2 + 20],
    ]) {
      const box = itemBounds({ ...odd, ...snapPosition(scene(odd), odd, x!, y!, options) });
      expect(box.minX).toBeGreaterThanOrEqual(0);
      expect(box.minY).toBeGreaterThanOrEqual(0);
      expect(box.maxX).toBeLessThanOrEqual(4000);
      expect(box.maxY).toBeLessThanOrEqual(3000);
    }
  });

  it("respects the rotated footprint", () => {
    const desk = item("a", { rotation_deg: 90 });
    expect(snapPosition(scene(desk), desk, 320, 520, options)).toEqual({ x_mm: 300, y_mm: 500 });
  });
});

describe("gaps", () => {
  it("measures to walls and to the nearer neighbour", () => {
    const a = item("a"); // x 1500..2500, y 1200..1800
    const b = item("b", { x_mm: 3200 }); // x 2700..3700
    const byside = Object.fromEntries(gapsAround(scene(a, b), a).map((g) => [g.side, g.distanceMm]));
    expect(byside).toEqual({ left: 1500, right: 200, top: 1200, bottom: 1200 });
  });

  it("never draws a gap through an overlapping neighbour", () => {
    const a = item("a"); // x 1500..2500
    const b = item("b", { x_mm: 1100, y_mm: 1700 }); // x 600..1600, overlaps a's left edge
    expect(gapsAround(scene(a, b), a).map((g) => g.side)).not.toContain("left");
  });

  it("never draws a gap through a wall the item has crossed", () => {
    const poking = item("a", { x_mm: 100 }); // x -400..600: through the left wall
    expect(gapsAround(scene(poking), poking).map((g) => g.side)).not.toContain("left");
  });

  it("shows no figure when a tilted neighbour is the nearest obstacle", () => {
    const a = item("a");
    const tilted = item("t", { x_mm: 3300, rotation_deg: 30 });
    const sides = gapsAround(scene(a, tilted), a).map((g) => g.side);
    expect(sides).not.toContain("right");
    expect(sides).toContain("left");
  });

  it("omits touching sides and non-right angles", () => {
    const flush = item("a", { x_mm: 500, y_mm: 300 });
    expect(gapsAround(scene(flush), flush).map((g) => g.side)).toEqual(["right", "bottom"]);
    const tilted = item("t", { rotation_deg: 30 });
    expect(gapsAround(scene(tilted), tilted)).toEqual([]);
  });
});

describe("placing a new item", () => {
  it("finds a free spot inside the room", () => {
    const existing = item("a", { x_mm: 500, y_mm: 300 });
    const added = item("b");
    const spot = findSpot(scene(existing), added);
    const box = itemBounds({ ...added, ...spot });
    expect(box.minX).toBeGreaterThanOrEqual(0);
    expect(box.minY >= 600 || box.minX >= 1000).toBe(true);
  });

  it("avoids the missing corner of an L-shaped room", () => {
    const room = emptyRoom(lShape(4000, 3000, 2500, 1500, "top-left"));
    const added = item("b");
    const box = itemBounds({ ...added, ...findSpot({ ...scene(), room }, added) });
    expect(box.minX >= 2500 || box.minY >= 1500).toBe(true);
  });

  it("falls back to the middle when nothing fits", () => {
    const huge = item("h", { width_mm: 9000 });
    expect(findSpot(scene(), huge)).toEqual({ x_mm: 2000, y_mm: 1500 });
  });
});
