/**
 * Walking through the room at eye height, in plan millimetres. Pure, so the
 * rules are tested without a browser: you stay a body's width from every wall
 * and never step into a piece of furniture or a fixed obstacle (rugs you can
 * walk on). A blocked step slides along whatever is in the way, as a person
 * walking into a wall at an angle would.
 */
import type { Corner } from "../scene/footprint";
import { onWall, wallInfos } from "../scene/openings";
import { roomBounds, walls } from "../scene/footprint";
import type { Item, Obstacle, Room } from "../scene/types";

/** Half a body's width: how close the eye may come to a wall or a piece. */
export const BODY_MM = 220;

type Solid = Pick<Item, "x_mm" | "y_mm" | "width_mm" | "depth_mm" | "rotation_deg">;

function insidePolygon([x, y]: Corner, polygon: Corner[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToSegment([px, py]: Corner, [ax, ay]: Corner, [bx, by]: Corner): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Inside a piece's footprint grown by `margin` on every side. */
function insideSolid([x, y]: Corner, solid: Solid, margin: number): boolean {
  const radians = (solid.rotation_deg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = x - solid.x_mm;
  const dy = y - solid.y_mm;
  const localX = dx * cos + dy * sin;
  const localY = -dx * sin + dy * cos;
  return Math.abs(localX) < solid.width_mm / 2 + margin && Math.abs(localY) < solid.depth_mm / 2 + margin;
}

export type Walkable = { room: Pick<Room, "vertices">; solids: Solid[] };

/** What the walker bumps into: every piece except rugs, and every fixed obstacle. */
export function walkable(room: Pick<Room, "vertices">, items: Item[], obstacles: Obstacle[]): Walkable {
  return { room, solids: [...items.filter((item) => item.kind !== "rug"), ...obstacles] };
}

/** Somewhere a person can stand: inside the room, clear of walls and furniture. */
export function canStand(world: Walkable, point: Corner, body = BODY_MM): boolean {
  const outline = world.room.vertices.map((v) => [v.x_mm, v.y_mm] as Corner);
  if (!insidePolygon(point, outline)) return false;
  if (walls(world.room).some((wall) =>
    distanceToSegment(point, [wall.a.x_mm, wall.a.y_mm], [wall.b.x_mm, wall.b.y_mm]) < body)) {
    return false;
  }
  return !world.solids.some((solid) => insideSolid(point, solid, body * 0.6));
}

/**
 * One step from `from` toward `to`. Steps longer than a quarter of a body are
 * split, so a quick step can't jump through a thin piece. Returns where the
 * walker ends up.
 */
export function step(world: Walkable, from: Corner, to: Corner, body = BODY_MM): Corner {
  const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const pieces = Math.max(1, Math.ceil(distance / (body / 4)));
  let at = from;
  for (let n = 1; n <= pieces; n++) {
    const dx = (to[0] - from[0]) / pieces;
    const dy = (to[1] - from[1]) / pieces;
    const candidates: Corner[] = [[at[0] + dx, at[1] + dy], [at[0] + dx, at[1]], [at[0], at[1] + dy]];
    const next = candidates.find((point) => canStand(world, point, body));
    if (!next) break;
    at = next;
  }
  return at;
}

/**
 * Where a walk starts: just inside the first door, facing into the room;
 * otherwise the first free spot on a grid, facing the room's middle.
 * `heading` is in radians, 0 along plan +x, growing toward plan +y.
 */
export function walkStart(
  world: Walkable,
  room: Pick<Room, "vertices" | "openings">,
): { at: Corner; heading: number } | null {
  const box = roomBounds(room);
  const middle: Corner = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  const facing = (at: Corner) => Math.atan2(middle[1] - at[1], middle[0] - at[0]);
  const infos = wallInfos(room as Room);
  for (const door of room.openings.filter((o) => o.kind === "door")) {
    const wall = infos[door.wall_index];
    if (!wall) continue;
    for (const depth of [500, 700, 900, 1200]) {
      const at = onWall(wall, door.offset_mm + door.width_mm / 2, depth);
      if (canStand(world, at)) return { at, heading: Math.atan2(wall.inward[1], wall.inward[0]) };
    }
  }
  if (canStand(world, middle)) return { at: middle, heading: -Math.PI / 2 };
  for (let y = box.minY + BODY_MM; y <= box.maxY - BODY_MM; y += 150) {
    for (let x = box.minX + BODY_MM; x <= box.maxX - BODY_MM; x += 150) {
      if (canStand(world, [x, y])) return { at: [x, y], heading: facing([x, y]) };
    }
  }
  return null;
}
