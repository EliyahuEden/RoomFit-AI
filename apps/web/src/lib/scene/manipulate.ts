/**
 * Direct manipulation maths: turning, resizing and sliding things with the
 * pointer. Pure functions, so the plan, the 3D view and the tests agree. They
 * only propose values; whether the result fits is still decided by the engine.
 */
import type { Corner } from "./footprint";
import { wallInfos, type WallInfo } from "./openings";
import { toHalf } from "./snap";
import { LIMITS, type Item, type Opening, type Room } from "./types";

const normalize = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

/**
 * The rotation that makes an item's front face the pointer. At 0° the front
 * faces +y (down the plan), and rotation is clockwise on the plan.
 */
export function rotationToward(center: Corner, pointer: Corner): number {
  const dx = pointer[0] - center[0];
  const dy = pointer[1] - center[1];
  if (dx === 0 && dy === 0) return 0;
  return normalize((Math.atan2(-dx, dy) * 180) / Math.PI);
}

/** Round an angle to a step (15°, 45°, 90°, or 1° for free turning). */
export function snapAngle(deg: number, step: number): number {
  return normalize(Math.round(deg / Math.max(1, step)) * Math.max(1, step));
}

/** Which snapping step a rotation drag uses for the keys held. */
export function rotationStep(keys: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) {
  if (keys.altKey) return 1;
  if (keys.ctrlKey || keys.metaKey) return 90;
  if (keys.shiftKey) return 45;
  return 15;
}

/** Unit vectors of an item's own width (x) and depth (y, towards the front) axes. */
export function itemAxes(rotationDeg: number): { ux: Corner; uy: Corner } {
  const r = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { ux: [cos, sin], uy: [-sin, cos] };
}

export type Edge = "left" | "right" | "front" | "back";

/** Where each edge's resize handle sits, in plan millimetres. */
export function edgeHandles(item: Item): Record<Edge, Corner> {
  const { ux, uy } = itemAxes(item.rotation_deg);
  const hw = item.width_mm / 2;
  const hd = item.depth_mm / 2;
  const at = (a: number, b: number): Corner => [
    item.x_mm + ux[0] * a + uy[0] * b,
    item.y_mm + ux[1] * a + uy[1] * b,
  ];
  return { right: at(hw, 0), left: at(-hw, 0), front: at(0, hd), back: at(0, -hd) };
}

/**
 * Drag one edge to the pointer while the opposite edge stays put. Sizes are
 * rounded to `stepMm` and kept within the API's limits.
 */
export function resizeToward(
  item: Item,
  edge: Edge,
  pointer: Corner,
  stepMm: number,
): Pick<Item, "x_mm" | "y_mm" | "width_mm" | "depth_mm"> {
  const { ux, uy } = itemAxes(item.rotation_deg);
  const alongWidth = edge === "left" || edge === "right";
  const axis = alongWidth ? ux : uy;
  const sign = edge === "right" || edge === "front" ? 1 : -1;
  const current = alongWidth ? item.width_mm : item.depth_mm;
  // The fixed edge, on the far side from the one being dragged.
  const fixed: Corner = [
    item.x_mm - axis[0] * sign * (current / 2),
    item.y_mm - axis[1] * sign * (current / 2),
  ];
  const reach = ((pointer[0] - fixed[0]) * axis[0] + (pointer[1] - fixed[1]) * axis[1]) * sign;
  const step = Math.max(1, stepMm);
  const size = Math.min(
    LIMITS.footprint.max,
    Math.max(LIMITS.footprint.min, Math.round(reach / step) * step),
  );
  const center: Corner = [
    fixed[0] + axis[0] * sign * (size / 2),
    fixed[1] + axis[1] * sign * (size / 2),
  ];
  return {
    x_mm: toHalf(center[0]),
    y_mm: toHalf(center[1]),
    width_mm: alongWidth ? size : item.width_mm,
    depth_mm: alongWidth ? item.depth_mm : size,
  };
}

/** A point measured against a wall: distance along it from the near end, and away from it. */
export function alongWall(wall: WallInfo, point: Corner): { along: number; away: number } {
  const dx = point[0] - wall.near[0];
  const dy = point[1] - wall.near[1];
  return {
    along: dx * wall.along[0] + dy * wall.along[1],
    away: Math.abs(dx * wall.inward[0] + dy * wall.inward[1]),
  };
}

/** Distance from a point to a wall segment (not the infinite line). */
export function distanceToWall(wall: WallInfo, point: Corner): number {
  const { along, away } = alongWall(wall, point);
  if (along >= 0 && along <= wall.lengthMm) return away;
  const end = along < 0 ? wall.near : [wall.near[0] + wall.along[0] * wall.lengthMm, wall.near[1] + wall.along[1] * wall.lengthMm];
  return Math.hypot(point[0] - end[0]!, point[1] - end[1]!);
}

/** The wall nearest to a point, if one is within `maxMm`. */
export function nearestWall(room: Room, point: Corner, maxMm = Infinity): WallInfo | null {
  let best: { wall: WallInfo; distance: number } | null = null;
  for (const wall of wallInfos(room)) {
    const distance = distanceToWall(wall, point);
    if (distance <= maxMm && (!best || distance < best.distance)) best = { wall, distance };
  }
  return best?.wall ?? null;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Slide an opening so that the point grabbed (`grab` mm from its near end) is
 * under the pointer. It may hop to another wall when the pointer is nearer to it.
 */
export function slideOpening(
  room: Room,
  opening: Opening,
  pointer: Corner,
  grab: number,
  stepMm: number,
  hopMm: number,
): Opening {
  const walls = wallInfos(room);
  const nearest = nearestWall(room, pointer, hopMm);
  const wall = nearest && nearest.lengthMm >= opening.width_mm ? nearest : walls[opening.wall_index]!;
  const { along } = alongWall(wall, pointer);
  const step = Math.max(1, stepMm);
  const raw = Math.round((along - grab) / step) * step;
  const offset = clamp(raw, 0, Math.max(0, Math.floor(wall.lengthMm - opening.width_mm)));
  return { ...opening, wall_index: wall.index, offset_mm: Math.round(offset) };
}

/** Drag one end of an opening along its wall; the other end stays put. */
export function resizeOpening(
  room: Room,
  opening: Opening,
  end: "near" | "far",
  pointer: Corner,
  stepMm: number,
): Opening {
  const wall = wallInfos(room)[opening.wall_index]!;
  const { along } = alongWall(wall, pointer);
  const step = Math.max(1, stepMm);
  const at = Math.round(along / step) * step;
  const min = LIMITS.openingWidth.min;
  if (end === "far") {
    const farEnd = clamp(at, opening.offset_mm + min, Math.floor(wall.lengthMm));
    return { ...opening, width_mm: Math.round(farEnd - opening.offset_mm) };
  }
  const farEnd = opening.offset_mm + opening.width_mm;
  const nearEnd = clamp(at, 0, farEnd - min);
  return { ...opening, offset_mm: Math.round(nearEnd), width_mm: Math.round(farEnd - nearEnd) };
}

/** Typical sizes for something dragged from the palette. Shown as typical until changed. */
export type OpeningTemplate = "door" | "sliding-door" | "passage" | "window";

export function openingFromTemplate(
  template: OpeningTemplate,
  room: Room,
  wall: WallInfo,
  centerAlong: number,
): Opening {
  const width = template === "window" ? 1200 : template === "passage" ? 900 : 800;
  const height = template === "window" ? 1200 : Math.min(2100, room.ceiling_height_mm);
  // Rounded to 10 mm, like other snapping, so a drop never lands on an odd millimetre.
  const offset = clamp(Math.round((centerAlong - width / 2) / 10) * 10, 0, Math.max(0, Math.floor(wall.lengthMm - width)));
  const count = room.openings.filter((o) => (template === "window" ? o.kind === "window" : o.kind === "door")).length + 1;
  const shared = {
    id: crypto.randomUUID(),
    wall_index: wall.index,
    offset_mm: offset,
    width_mm: width,
    height_mm: height,
  };
  if (template === "window") {
    return {
      ...shared,
      name: `Window ${count}`,
      kind: "window",
      sill_height_mm: Math.max(0, Math.min(900, room.ceiling_height_mm - height)),
    };
  }
  return {
    ...shared,
    name: `Door ${count}`,
    kind: "door",
    door_type: template === "sliding-door" ? "sliding" : template === "passage" ? "open" : "hinged",
    hinge: "near",
    swing: "inward",
    open_angle_deg: 90,
    track_depth_mm: template === "sliding-door" ? 60 : 0,
  };
}
