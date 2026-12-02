import { describe, expect, it } from "vitest";

import { averageColour } from "@/features/photos/PhotoTools";
import { wallsWithoutPhoto } from "@/features/photos/PhotosPanel";
import { photoSwatches } from "@/features/studio/RoomLook";
import type { Photo } from "@/lib/api";

import { scaleToWall, statusOf, withStatus } from "./calibrate";
import { walls } from "./footprint";
import { rectangle } from "./room";
import { initialState, reducer } from "./store";
import { DEFAULT_RULES, type Door, type Item, type Room, type Scene } from "./types";

const door: Door = {
  kind: "door", id: "d", name: "Door", wall_index: 2, offset_mm: 500, width_mm: 800,
  height_mm: 2000, door_type: "hinged", hinge: "near", swing: "inward", open_angle_deg: 90,
  track_depth_mm: 0,
};
const bed: Item = {
  id: "bed", name: "Bed", kind: "bed", width_mm: 1600, depth_mm: 2000, height_mm: 500,
  x_mm: 2000, y_mm: 1500, rotation_deg: 0, dimension_source: "user_confirmed", elevation_mm: 0,
  access: [], locked: false, appearance: null, shopping: null,
};
const room = (patch: Partial<Room> = {}): Room => ({
  vertices: rectangle(4000, 3500), ceiling_height_mm: 2500, openings: [door],
  features_confirmed: true, size_estimated: true, geometry_status: "estimated", look: null, ...patch,
});
const scene = (patch: Partial<Room> = {}): Scene => ({
  schema_version: 3, display_unit: "cm", room: room(patch), items: [bed], obstacles: [],
  rules: { ...DEFAULT_RULES }, budget: null,
});

describe("room status", () => {
  it("falls back to the estimate flag for older rooms", () => {
    expect(statusOf(room({ geometry_status: null, size_estimated: true }))).toBe("estimated");
    expect(statusOf(room({ geometry_status: null, size_estimated: false }))).toBe("measured");
    expect(statusOf(room({ geometry_status: "calibrated" }))).toBe("calibrated");
  });

  it("keeps the estimate flag in step with the status", () => {
    expect(withStatus(room(), "measured")).toMatchObject({ geometry_status: "measured", size_estimated: false });
    expect(withStatus(room(), "calibrated")).toMatchObject({ geometry_status: "calibrated", size_estimated: true });
  });
});

describe("scaling a traced room from one measured wall", () => {
  it("scales walls, openings and where furniture stands, but not furniture sizes", () => {
    const result = scaleToWall(scene(), 0, 4400);
    expect(result.problems).toEqual([]);
    const lengths = walls(result.scene.room).map((w) => Math.round(w.lengthMm));
    expect(lengths).toEqual([4400, 3850, 4400, 3850]);
    expect(result.scene.room.openings[0]).toMatchObject({ offset_mm: 550, width_mm: 880 });
    expect(result.scene.items[0]).toMatchObject({ x_mm: 2200, y_mm: 1650, width_mm: 1600, depth_mm: 2000 });
    expect(result.scene.room.ceiling_height_mm).toBe(2500);
    expect(result.scene.room).toMatchObject({ geometry_status: "calibrated", size_estimated: true });
  });

  it("refuses a length far from the tracing, so a typo can't wreck the room", () => {
    expect(scaleToWall(scene(), 0, 40_000).problems[0]).toMatch(/four times/);
    expect(scaleToWall(scene(), 0, 0).problems[0]).toMatch(/measured length/);
    expect(scaleToWall(scene(), 9, 4000).problems[0]).toMatch(/Choose a wall/);
  });

  it("reports furniture left outside when the room shrinks", () => {
    const tight = { ...scene(), items: [{ ...bed, x_mm: 3100, width_mm: 1600 }] };
    expect(scaleToWall(tight, 0, 2400).outside).toEqual(["Bed"]);
  });

  it("is one undoable step in the editor", () => {
    const start = initialState(scene(), 1);
    const scaled = reducer(start, { type: "replaceRoom", scene: scaleToWall(scene(), 0, 4400).scene });
    expect(scaled.present.room.geometry_status).toBe("calibrated");
    expect(reducer(scaled, { type: "undo" }).present).toEqual(start.present);
  });
});

describe("editor actions for status and looks", () => {
  it("sets the status and the flag together", () => {
    const measured = reducer(initialState(scene(), 1), { type: "setGeometryStatus", status: "measured" });
    expect(measured.present.room).toMatchObject({ geometry_status: "measured", size_estimated: false });
    // The older action keeps a set status in step too.
    const again = reducer(measured, { type: "setSizeEstimated", estimated: true });
    expect(again.present.room).toMatchObject({ geometry_status: "estimated", size_estimated: true });
  });

  it("sets the room's look", () => {
    const look = { walls: { color: "#e9e2d6", texture_id: null, tile_width_mm: null, tile_height_mm: null }, floor: null };
    const next = reducer(initialState(scene(), 1), { type: "setRoomLook", look });
    expect(next.present.room.look).toEqual(look);
  });
});

const photo = (patch: Partial<Photo>): Photo => ({
  id: "p", status: "ready", width: 1600, height: 1200, notes: [], colours: [], walls: [],
  failure: null, created_at: "2026-12-03T00:00:00Z", ...patch,
});

describe("photo helpers", () => {
  it("lists walls that no ready photo shows", () => {
    const photos = [photo({ walls: [0, 2] }), photo({ walls: [3], status: "processing" })];
    expect(wallsWithoutPhoto(photos, 4)).toEqual([1, 3]);
  });

  it("offers the photos' main colours, most common first, without repeats", () => {
    const photos = [
      photo({ colours: [{ hex: "#AABBCC", share: 0.2 }, { hex: "#112233", share: 0.6 }] }),
      photo({ colours: [{ hex: "#aabbcc", share: 0.5 }] }),
    ];
    expect(photoSwatches(photos)).toEqual(["#112233", "#aabbcc"]);
  });

  it("averages a sampled patch of pixels", () => {
    const pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]);
    expect(averageColour(pixels)).toBe("#800080");
  });
});
