/**
 * A fast, approximate check used only while something is being dragged, so the
 * screen can react on every pointer move. It looks at footprints alone: overlaps
 * between solid pieces and leaving the room. The engine's full check runs as soon
 * as the drag ends, and only the engine's report is ever called a fit result.
 */
import { footprint, walls, type Corner } from "./footprint";
import type { Item, Scene } from "./types";

export type QuickFit = { overlaps: string[]; outside: boolean };

const EPSILON = 0.5; // half a millimetre: touching edges are not an overlap

function project(corners: Corner[], axis: Corner): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of corners) {
    const d = x * axis[0] + y * axis[1];
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

/** Separating-axis test for two convex polygons. */
export function convexOverlap(a: Corner[], b: Corner[]): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i++) {
      const p = shape[i]!;
      const q = shape[(i + 1) % shape.length]!;
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const axis: Corner = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
      const [minA, maxA] = project(a, axis);
      const [minB, maxB] = project(b, axis);
      if (maxA <= minB + EPSILON || maxB <= minA + EPSILON) return false;
    }
  }
  return true;
}

export function pointInRoom(scene: Pick<Scene, "room">, [x, y]: Corner): boolean {
  let inside = false;
  for (const { a, b } of walls(scene.room)) {
    if (a.y_mm > y !== b.y_mm > y) {
      const at = a.x_mm + ((y - a.y_mm) / (b.y_mm - a.y_mm)) * (b.x_mm - a.x_mm);
      if (x < at) inside = !inside;
    }
  }
  return inside;
}

function segmentsCross(p1: Corner, p2: Corner, q1: Corner, q2: Corner): boolean {
  const cross = (o: Corner, a: Corner, b: Corner) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > EPSILON && d2 < -EPSILON) || (d1 < -EPSILON && d2 > EPSILON)) &&
    ((d3 > EPSILON && d4 < -EPSILON) || (d3 < -EPSILON && d4 > EPSILON));
}

/** Whether any part of the footprint is outside the room's outline. */
export function leavesRoom(scene: Pick<Scene, "room">, corners: Corner[]): boolean {
  // Pull each corner a hair towards the centre so pieces flush with a wall count as inside.
  const cx = corners.reduce((s, c) => s + c[0], 0) / corners.length;
  const cy = corners.reduce((s, c) => s + c[1], 0) / corners.length;
  const inset = corners.map(([x, y]): Corner => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((cx - x) / d) * EPSILON * 2, y + ((cy - y) / d) * EPSILON * 2];
  });
  if (inset.some((corner) => !pointInRoom(scene, corner))) return true;
  // A concave room corner can poke into a piece whose corners are all inside.
  return walls(scene.room).some(({ a, b }) =>
    inset.some((p, i) => segmentsCross(p, inset[(i + 1) % inset.length]!, [a.x_mm, a.y_mm], [b.x_mm, b.y_mm])),
  );
}

const verticalOverlap = (a: Pick<Item, "elevation_mm" | "height_mm">, b: Pick<Item, "elevation_mm" | "height_mm">) =>
  a.elevation_mm < b.elevation_mm + b.height_mm && b.elevation_mm < a.elevation_mm + a.height_mm;

/** What the dragged item is touching right now. Rugs lie under furniture and overlap nothing. */
export function quickFit(scene: Scene, id: string): QuickFit {
  const item = scene.items.find((candidate) => candidate.id === id);
  if (!item) return { overlaps: [], outside: false };
  const corners = footprint(item);
  const outside = leavesRoom(scene, corners);
  if (item.kind === "rug") return { overlaps: [], outside };
  const overlaps: string[] = [];
  for (const other of scene.items) {
    if (other.id === id || other.kind === "rug" || !verticalOverlap(item, other)) continue;
    if (convexOverlap(corners, footprint(other))) overlaps.push(other.id);
  }
  for (const obstacle of scene.obstacles) {
    if (convexOverlap(corners, footprint(obstacle))) overlaps.push(obstacle.id);
  }
  return { overlaps, outside };
}
