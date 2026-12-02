import { describe, expect, it } from "vitest";

import type { Change } from "@/lib/api";
import { initialState, isDirty, reducer } from "@/lib/scene/store";
import { DEFAULT_RULES, type Item, type Scene } from "@/lib/scene/types";
import { rectangle } from "@/lib/scene/room";

import { describeChange, ghostsOf } from "./describe";

const item = (patch: Partial<Item> = {}): Item => ({
  id: "a", name: "Desk", kind: "desk", width_mm: 1400, depth_mm: 700, height_mm: 750,
  elevation_mm: 0, x_mm: 700, y_mm: 350, rotation_deg: 0,
  dimension_source: "user_confirmed", access: [], locked: false, appearance: null, shopping: null, ...patch,
});

const change = (kind: Change["kind"], before: Item | null, after: Item | null): Change => ({
  kind, item_id: "a", name: "Desk", before, after, loses_confirmation: false,
});

describe("describing a change", () => {
  it("gives both positions in the display unit", () => {
    expect(describeChange(change("moved", item(), item({ y_mm: 2000.5 })), "cm")).toBe(
      "Desk: move its centre from 70, 35 cm to 70, 200.05 cm.",
    );
  });

  it("mentions a turn, alone or with a move", () => {
    expect(describeChange(change("moved", item(), item({ rotation_deg: 90 })), "cm")).toBe(
      "Desk: turn it from 0° to 90°.",
    );
    expect(
      describeChange(change("moved", item(), item({ x_mm: 800, rotation_deg: 90 })), "m"),
    ).toContain("to 0.8, 0.35 m and turn it");
  });

  it("covers adding, removing and resizing", () => {
    expect(describeChange(change("added", null, item()), "mm")).toContain("Add Desk (1400 × 700");
    expect(describeChange(change("removed", item(), null), "cm")).toBe("Remove Desk from the room.");
    expect(describeChange(change("resized", item(), item({ width_mm: 1000 })), "cm")).toBe(
      "Resize Desk from 140 × 70 × 75 cm to 100 × 70 × 75 cm.",
    );
  });

  it("draws one ghost per item that existed before", () => {
    const moved = change("moved", item(), item({ x_mm: 900 }));
    const resized = change("resized", item(), item({ x_mm: 900 }));
    expect(ghostsOf([moved, resized, change("added", null, item())])).toHaveLength(1);
  });
});

describe("adopting an applied change in the editor", () => {
  const scene = (items: Item[]): Scene => ({
    schema_version: 3, display_unit: "cm",
    room: { vertices: rectangle(4000, 3000), ceiling_height_mm: 2600, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null },
    items, obstacles: [], rules: { ...DEFAULT_RULES }, budget: null,
  });

  it("is clean at the new revision, and one undo returns the earlier layout", () => {
    const start = initialState(scene([item()]), 1);
    const after = scene([item({ y_mm: 2000 })]);

    const applied = reducer(start, { type: "applied", scene: after, revision: 2 });

    expect(applied.present).toBe(after);
    expect(applied.revision).toBe(2);
    expect(isDirty(applied)).toBe(false);
    const undone = reducer(applied, { type: "undo" });
    expect(undone.present).toBe(start.present);
    // Undone in the editor but not yet saved.
    expect(isDirty(undone)).toBe(true);
  });
});
