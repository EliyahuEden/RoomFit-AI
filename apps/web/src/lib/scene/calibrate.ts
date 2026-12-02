/**
 * A room's status and its scale: how the shape was obtained, and scaling a
 * traced room from one wall the user measured.
 */
import { walls } from "./footprint";
import { checkRoom, type RoomEditResult } from "./roomEdit";
import type { Room, Scene } from "./types";

export type GeometryStatus = "estimated" | "calibrated" | "measured";

/** The status to show: older rooms have only the estimate flag. */
export function statusOf(room: Room): GeometryStatus {
  return room.geometry_status ?? (room.size_estimated ? "estimated" : "measured");
}

export const STATUS_TEXT: Record<GeometryStatus, { label: string; detail: string }> = {
  estimated: {
    label: "Estimated",
    detail: "The walls and ceiling are guesses. Checks run, but the room can’t pass all checks until it’s measured.",
  },
  calibrated: {
    label: "Scaled from one wall",
    detail: "One wall is measured and the others follow your tracing. Measure the rest to be sure of the fit.",
  },
  measured: {
    label: "Measured",
    detail: "You’ve said every wall and the ceiling are measured.",
  },
};

/** The room with a new status; the estimate flag always agrees with it. */
export function withStatus(room: Room, status: GeometryStatus): Room {
  return { ...room, geometry_status: status, size_estimated: status !== "measured" };
}

export const MAX_SCALE_CHANGE = 4;

/**
 * Scales the whole room so wall `index` has the measured length: corners,
 * doors and windows along their walls, and where furniture and fixed
 * obstacles stand. Sizes of furniture and obstacles are their own and stay.
 * The ceiling is measured separately and stays too.
 */
export function scaleToWall(scene: Scene, index: number, measuredMm: number): RoomEditResult {
  const wall = walls(scene.room)[index];
  if (!wall || wall.lengthMm <= 0) {
    return { scene, problems: ["Choose a wall to measure."], outside: [] };
  }
  const factor = measuredMm / wall.lengthMm;
  if (!Number.isFinite(factor) || factor <= 0) {
    return { scene, problems: ["Enter the wall’s measured length."], outside: [] };
  }
  if (factor > MAX_SCALE_CHANGE || factor < 1 / MAX_SCALE_CHANGE) {
    return {
      scene,
      problems: ["That’s more than four times larger or smaller than the tracing. Check the wall and the length."],
      outside: [],
    };
  }
  const s = (v: number) => Math.round(v * factor);
  const room: Room = withStatus(
    {
      ...scene.room,
      vertices: scene.room.vertices.map((p) => ({ x_mm: s(p.x_mm), y_mm: s(p.y_mm) })),
      openings: scene.room.openings.map((o) => ({
        ...o,
        offset_mm: s(o.offset_mm),
        width_mm: Math.max(100, s(o.width_mm)),
      })),
    },
    "calibrated",
  );
  const next: Scene = {
    ...scene,
    room,
    items: scene.items.map((i) => ({ ...i, x_mm: s(i.x_mm), y_mm: s(i.y_mm) })),
    obstacles: scene.obstacles.map((o) => ({ ...o, x_mm: s(o.x_mm), y_mm: s(o.y_mm) })),
  };
  return { scene: next, ...checkRoom(next) };
}
