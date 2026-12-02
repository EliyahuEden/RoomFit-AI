/**
 * The clearance map: for points across the floor, how wide a gap is free
 * there, between furniture, fixed obstacles and walls. A drawing aid for seeing
 * tight spots at a glance; the fit check, not this, decides what fits.
 */
import { footprint, type Corner } from "./footprint";
import type { Scene } from "./types";

/** Pieces this high off the floor (wall shelves, a TV on the wall) leave the floor free. */
export const FLOOR_FREE_ABOVE_MM = 1200;

export type ClearanceGrid = {
  originX: number;
  originY: number;
  cell: number;
  cols: number;
  rows: number;
  /** Free gap width in mm at each cell centre, row by row; -1 outside the room. */
  gaps: Float32Array;
};

function inside(x: number, y: number, polygon: Corner[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function toSegment(x: number, y: number, [ax, ay]: Corner, [bx, by]: Corner): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

function toEdges(x: number, y: number, polygon: Corner[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    best = Math.min(best, toSegment(x, y, polygon[i]!, polygon[(i + 1) % polygon.length]!));
  }
  return best;
}

/** What takes up floor: furniture except rugs and high pieces, and fixed obstacles. */
export function floorSolids(scene: Pick<Scene, "items" | "obstacles">): Corner[][] {
  const items = scene.items
    .filter((item) => item.kind !== "rug" && item.elevation_mm < FLOOR_FREE_ABOVE_MM)
    .map((item) => footprint(item));
  const obstacles = scene.obstacles
    .filter((o) => o.elevation_mm < FLOOR_FREE_ABOVE_MM)
    .map((o) => footprint(o));
  return [...items, ...obstacles];
}

/**
 * The free gap at each cell: twice the distance to the nearest solid or wall,
 * the widest passage centred there. Cells under furniture are 0. The cell size
 * grows with the room so the work stays bounded (about 12,000 cells at most).
 */
export function clearanceGrid(scene: Pick<Scene, "room" | "items" | "obstacles">): ClearanceGrid {
  const room: Corner[] = scene.room.vertices.map((v) => [v.x_mm, v.y_mm]);
  const xs = room.map(([x]) => x);
  const ys = room.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX;
  const height = Math.max(...ys) - minY;
  const cell = Math.max(50, Math.ceil(Math.sqrt((width * height) / 12_000) / 10) * 10);
  const cols = Math.max(1, Math.ceil(width / cell));
  const rows = Math.max(1, Math.ceil(height / cell));
  const solids = floorSolids(scene);
  const gaps = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = minX + (c + 0.5) * cell;
      const y = minY + (r + 0.5) * cell;
      if (!inside(x, y, room)) {
        gaps[r * cols + c] = -1;
        continue;
      }
      let nearest = toEdges(x, y, room);
      for (const solid of solids) {
        if (inside(x, y, solid)) {
          nearest = 0;
          break;
        }
        nearest = Math.min(nearest, toEdges(x, y, solid));
      }
      gaps[r * cols + c] = 2 * nearest;
    }
  }
  return { originX: minX, originY: minY, cell, cols, rows, gaps };
}

export type Band = "blocked" | "tight" | "narrow" | "open";

/** Below the walkway width is tight; up to half as much again is narrow. */
export function band(gapMm: number, walkwayMm: number): Band {
  if (gapMm <= 0) return "blocked";
  if (gapMm < walkwayMm) return "tight";
  if (gapMm < walkwayMm * 1.5) return "narrow";
  return "open";
}
