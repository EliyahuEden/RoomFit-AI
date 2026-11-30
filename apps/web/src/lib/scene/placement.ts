/**
 * Pick a starting spot for a new item. This is a convenience, not a fit check: it
 * compares bounding boxes, and if nothing is free the item goes to the middle and
 * the engine reports whatever is wrong there.
 */
import { itemBounds, roomBounds, walls, type Box } from "./footprint";
import type { Item, Scene } from "./types";

const STEP_MM = 100;

const boxesOverlap = (a: Box, b: Box) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/** True when a wall passes through the interior of the box (e.g. an L-shape corner). */
function crossesWall(box: Box, scene: Scene): boolean {
  return walls(scene.room).some(({ a, b }) =>
    boxesOverlap(box, {
      minX: Math.min(a.x_mm, b.x_mm),
      maxX: Math.max(a.x_mm, b.x_mm),
      minY: Math.min(a.y_mm, b.y_mm),
      maxY: Math.max(a.y_mm, b.y_mm),
    }),
  );
}

function insideRoom(x: number, y: number, scene: Scene): boolean {
  // Even-odd ray cast.
  let inside = false;
  for (const { a, b } of walls(scene.room)) {
    if (a.y_mm > y !== b.y_mm > y) {
      const at = a.x_mm + ((y - a.y_mm) / (b.y_mm - a.y_mm)) * (b.x_mm - a.x_mm);
      if (x < at) inside = !inside;
    }
  }
  return inside;
}

export function findSpot(scene: Scene, item: Item): { x_mm: number; y_mm: number } {
  const room = roomBounds(scene.room);
  const local = itemBounds({ ...item, x_mm: 0, y_mm: 0 });
  const halfX = Math.ceil(local.maxX);
  const halfY = Math.ceil(local.maxY);
  // Rugs lie under furniture, so they neither take space nor need free space.
  const solids = [...scene.items.filter((i) => i.kind !== "rug"), ...scene.obstacles];
  const taken = item.kind === "rug" ? [] : solids.map(itemBounds);

  for (let y = room.minY + halfY; y <= room.maxY - halfY; y += STEP_MM) {
    for (let x = room.minX + halfX; x <= room.maxX - halfX; x += STEP_MM) {
      const box = { minX: x - halfX, minY: y - halfY, maxX: x + halfX, maxY: y + halfY };
      if (taken.some((other) => boxesOverlap(box, other))) continue;
      if (crossesWall(box, scene) || !insideRoom(x, y, scene)) continue;
      return { x_mm: x, y_mm: y };
    }
  }
  return {
    x_mm: Math.round((room.minX + room.maxX) / 2),
    y_mm: Math.round((room.minY + room.maxY) / 2),
  };
}
