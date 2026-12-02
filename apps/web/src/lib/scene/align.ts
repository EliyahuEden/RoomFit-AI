/**
 * Pushing a piece flush against a wall: drawing-side geometry for an editing
 * shortcut. The engine still checks the result like any other move.
 */
import { boundsOf, footprint, walls } from "./footprint";
import type { Item, Room } from "./types";

export type WallSide = "left" | "right" | "top" | "bottom";

type Placed = Pick<Item, "x_mm" | "y_mm" | "width_mm" | "depth_mm" | "rotation_deg">;

// Positions are stored in half millimetres.
const up = (v: number) => Math.ceil(v * 2) / 2;
const down = (v: number) => Math.floor(v * 2) / 2;

/**
 * Where the piece would sit touching the nearest wall on that side, keeping its
 * rotation and its position along the wall. Only walls facing the piece, and
 * level with it, count, so in an L-shaped room it stops at the inner corner.
 * Null when there is no such wall.
 */
export function pushToWall(
  item: Placed,
  room: Pick<Room, "vertices">,
  side: WallSide,
): { x_mm: number; y_mm: number } | null {
  const box = boundsOf(footprint(item));
  const horizontal = side === "left" || side === "right";
  const candidates = walls(room).flatMap((wall) => {
    const vertical = wall.a.x_mm === wall.b.x_mm;
    if (vertical !== horizontal) return [];
    const at = horizontal ? wall.a.x_mm : wall.a.y_mm;
    const [from, to] = horizontal
      ? [Math.min(wall.a.y_mm, wall.b.y_mm), Math.max(wall.a.y_mm, wall.b.y_mm)]
      : [Math.min(wall.a.x_mm, wall.b.x_mm), Math.max(wall.a.x_mm, wall.b.x_mm)];
    const [lo, hi] = horizontal ? [box.minY, box.maxY] : [box.minX, box.maxX];
    if (Math.min(hi, to) - Math.max(lo, from) <= 0) return [];
    const facing = horizontal ? wall.inward[0] : wall.inward[1];
    const centre = horizontal ? item.x_mm : item.y_mm;
    if (side === "left" || side === "top") return facing > 0 && at <= centre ? [at] : [];
    return facing < 0 && at >= centre ? [at] : [];
  });
  if (candidates.length === 0) return null;
  switch (side) {
    case "left":
      return { x_mm: up(item.x_mm + Math.max(...candidates) - box.minX), y_mm: item.y_mm };
    case "right":
      return { x_mm: down(item.x_mm + Math.min(...candidates) - box.maxX), y_mm: item.y_mm };
    case "top":
      return { x_mm: item.x_mm, y_mm: up(item.y_mm + Math.max(...candidates) - box.minY) };
    case "bottom":
      return { x_mm: item.x_mm, y_mm: down(item.y_mm + Math.min(...candidates) - box.maxY) };
  }
}
