/**
 * Free distance from each side of an item to the nearest wall or item, shown as
 * dimension lines. Informational only. Offered just for right-angle rotations,
 * where the edges are straight and the figure is exact.
 */
import { itemBounds, walls } from "./footprint";
import type { Item, Scene } from "./types";

export type Gap = {
  side: "left" | "right" | "top" | "bottom";
  distanceMm: number;
  from: [number, number];
  to: [number, number];
};

const isRightAngle = (item: { rotation_deg: number }) => item.rotation_deg % 90 === 0;

type Solid = { elevation_mm: number; height_mm: number; kind: string };

/** Rugs and things entirely above or below do not limit sideways space. */
const shareHeight = (a: Solid, b: Solid) =>
  a.kind !== "rug" &&
  b.kind !== "rug" &&
  a.elevation_mm < b.elevation_mm + b.height_mm &&
  b.elevation_mm < a.elevation_mm + a.height_mm;

export function gapsAround(scene: Scene, item: Item): Gap[] {
  if (!isRightAngle(item)) return [];
  const self = itemBounds(item);
  const result: Gap[] = [];

  for (const side of ["left", "right", "top", "bottom"] as const) {
    const horizontal = side === "left" || side === "right";
    const forward = side === "right" || side === "bottom";
    const edge = horizontal
      ? forward ? self.maxX : self.minX
      : forward ? self.maxY : self.minY;
    const span = horizontal ? [self.minY, self.maxY] : [self.minX, self.maxX];

    type Found = { distance: number; low: number; high: number; exact: boolean };
    let best: Found | null = null;
    const consider = (at: number, low: number, high: number, exact = true) => {
      const from = Math.max(low, span[0]!);
      const to = Math.min(high, span[1]!);
      const distance = forward ? at - edge : edge - at;
      if (to > from && distance >= 0 && (!best || distance < best.distance)) {
        best = { distance, low: from, high: to, exact };
      }
    };

    // The item's opposite edge, to detect things already crossing this side.
    const far = horizontal
      ? forward ? self.minX : self.maxX
      : forward ? self.minY : self.maxY;
    const insideSelf = (at: number) => at > Math.min(edge, far) && at < Math.max(edge, far);

    for (const wall of walls(scene.room)) {
      const slanted = wall.a.x_mm !== wall.b.x_mm && wall.a.y_mm !== wall.b.y_mm;
      if (slanted) {
        // Clip the slanted wall to the item's span; its nearest point there may
        // be the closest thing, but no straight dimension line measures it.
        const [p0, q0] = horizontal ? [wall.a.y_mm, wall.b.y_mm] : [wall.a.x_mm, wall.b.x_mm];
        const [pa, qa] = horizontal ? [wall.a.x_mm, wall.b.x_mm] : [wall.a.y_mm, wall.b.y_mm];
        const lo = Math.max(Math.min(p0, q0), span[0]!);
        const hi = Math.min(Math.max(p0, q0), span[1]!);
        if (hi <= lo) continue;
        const atCross = (c: number) => pa + ((c - p0) / (q0 - p0)) * (qa - pa);
        const ends = [atCross(lo), atCross(hi)];
        const at = forward ? Math.min(...ends) : Math.max(...ends);
        consider(insideSelf(at) ? edge : at, lo, hi, false);
        continue;
      }
      if ((wall.a.x_mm === wall.b.x_mm) !== horizontal) continue;
      const [p, q] = horizontal ? [wall.a.y_mm, wall.b.y_mm] : [wall.a.x_mm, wall.b.x_mm];
      const at = horizontal ? wall.a.x_mm : wall.a.y_mm;
      // A wall running through the item means there is no free space on this side.
      consider(insideSelf(at) ? edge : at, Math.min(p, q), Math.max(p, q));
    }
    for (const other of [...scene.items, ...scene.obstacles]) {
      if (other.id === item.id || !shareHeight(item, other)) continue;
      const box = itemBounds(other);
      const [near, beyond] = horizontal
        ? forward ? [box.minX, box.maxX] : [box.maxX, box.minX]
        : forward ? [box.minY, box.maxY] : [box.maxY, box.minY];
      // A neighbour straddling this edge overlaps us: the free distance is zero.
      const straddles = (edge - near) * (edge - beyond) < 0;
      const [low, high] = horizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
      // A tilted neighbour's bounding box only approximates it.
      consider(straddles ? edge : near, low, high, isRightAngle(other));
    }

    const found = best as Found | null;
    // If the nearest thing is only approximately known, show no number at all.
    if (!found || !found.exact || found.distance <= 0) continue;
    const middle = (found.low + found.high) / 2;
    const target = forward ? edge + found.distance : edge - found.distance;
    result.push({
      side,
      distanceMm: found.distance,
      from: horizontal ? [edge, middle] : [middle, edge],
      to: horizontal ? [target, middle] : [middle, target],
    });
  }
  return result;
}
