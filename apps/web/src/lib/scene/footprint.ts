/**
 * Drawing-only geometry. It never decides whether something fits: the API's
 * engine does. It must match roomfit/geometry/footprint.py, and both are tested
 * against contracts/footprint-cases.json.
 */
import type { Item, Point, Room } from "./types";

export type Corner = [number, number];

type Placed = Pick<Item, "x_mm" | "y_mm" | "width_mm" | "depth_mm" | "rotation_deg">;

const EXACT: Record<number, Corner> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

export function footprint(item: Placed): Corner[] {
  const angle = ((item.rotation_deg % 360) + 360) % 360;
  const radians = (angle * Math.PI) / 180;
  const [cos, sin] = EXACT[angle] ?? [Math.cos(radians), Math.sin(radians)];
  const halfW = item.width_mm / 2;
  const halfD = item.depth_mm / 2;
  const local: Corner[] = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ];
  return local.map(([x, y]) => [item.x_mm + x * cos - y * sin, item.y_mm + x * sin + y * cos]);
}

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

export function boundsOf(corners: Corner[]): Box {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

export const itemBounds = (item: Placed): Box => boundsOf(footprint(item));

export const roomBounds = (room: Pick<Room, "vertices">): Box =>
  boundsOf(room.vertices.map((p): Corner => [p.x_mm, p.y_mm]));

export type Wall = { a: Point; b: Point; lengthMm: number; inward: Corner };

/** Walls with unit normals pointing into the room, for either winding order. */
export function walls(room: Pick<Room, "vertices">): Wall[] {
  const points = room.vertices;
  let twiceArea = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    twiceArea += p.x_mm * q.y_mm - q.x_mm * p.y_mm;
  });
  const sign = twiceArea > 0 ? 1 : -1;
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const dx = b.x_mm - a.x_mm;
    const dy = b.y_mm - a.y_mm;
    const lengthMm = Math.hypot(dx, dy);
    // "+ 0" turns -0 into 0.
    const inward: Corner = [(-dy * sign) / lengthMm + 0, (dx * sign) / lengthMm + 0];
    return { a, b, lengthMm, inward };
  });
}
