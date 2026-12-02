/**
 * Snap a dragged item to wall lines and neighbouring edges, else to a grid.
 *
 * Centres are stored in half millimetres, so right-angle items sit exactly on an
 * edge. A tilted item's edge is not a round number; it is rounded away from the
 * target, leaving a sub-millimetre gap and never an overlap.
 */
import { itemBounds, walls } from "./footprint";
import type { Item, Scene } from "./types";

export type SnapOptions = { gridMm: number; thresholdMm: number };

type Axis = "x" | "y";
type Span = [number, number];
/**
 * An edge line to align with, and the extent over which it exists. `edge` limits
 * which side of the moving item may touch it: walls only attract from indoors.
 */
type Line = { at: number; span: Span; edge: "low" | "high" | "either" };

const overlaps = (a: Span, b: Span, slack: number) => a[0] < b[1] + slack && b[0] < a[1] + slack;

const NOISE = 1e-6;
export const toHalf = (value: number) => Math.round(value * 2) / 2;
const halfUp = (value: number) => Math.ceil(value * 2 - NOISE) / 2;
const halfDown = (value: number) => Math.floor(value * 2 + NOISE) / 2;

function lines(scene: Scene, movingId: string, axis: Axis): Line[] {
  const result: Line[] = [];
  for (const wall of walls(scene.room)) {
    const vertical = wall.a.x_mm === wall.b.x_mm;
    if ((axis === "x") !== vertical) continue;
    const ends: Span =
      axis === "x" ? [wall.a.y_mm, wall.b.y_mm] : [wall.a.x_mm, wall.b.x_mm];
    result.push({
      at: axis === "x" ? wall.a.x_mm : wall.a.y_mm,
      span: [Math.min(...ends), Math.max(...ends)],
      edge: wall.inward[axis === "x" ? 0 : 1] > 0 ? "low" : "high",
    });
  }
  const neighbours = [...scene.items.filter((i) => i.kind !== "rug"), ...scene.obstacles];
  for (const other of neighbours) {
    if (other.id === movingId) continue;
    const box = itemBounds(other);
    const span: Span = axis === "x" ? [box.minY, box.maxY] : [box.minX, box.maxX];
    const [min, max] = axis === "x" ? [box.minX, box.maxX] : [box.minY, box.maxY];
    result.push({ at: min, span, edge: "either" }, { at: max, span, edge: "either" });
  }
  return result;
}

function snapAxis(
  center: number,
  half: number,
  crossSpan: Span,
  candidates: Line[],
  { gridMm, thresholdMm }: SnapOptions,
): { value: number; line: Line | null } {
  let best: { value: number; distance: number; line: Line } | null = null;
  for (const line of candidates) {
    if (!overlaps(crossSpan, line.span, thresholdMm)) continue;
    const options: { exact: number; value: number }[] = [];
    if (line.edge !== "high") {
      options.push({ exact: line.at + half, value: halfUp(line.at + half) });
    }
    if (line.edge !== "low") {
      options.push({ exact: line.at - half, value: halfDown(line.at - half) });
    }
    for (const option of options) {
      const distance = Math.abs(option.exact - center);
      if (distance <= thresholdMm && (!best || distance < best.distance)) {
        best = { value: option.value, distance, line };
      }
    }
  }
  if (best) return { value: best.value, line: best.line };
  if (gridMm <= 1) return { value: Math.round(center), line: null };
  // Align the low edge to the grid, so reported gaps are round numbers.
  return { value: halfUp(Math.round((center - half) / gridMm) * gridMm + half), line: null };
}

/** A line something snapped to, drawn while dragging: `x` lines are vertical. */
export type Guide = { axis: Axis; at: number; from: number; to: number };

export function snapPosition(
  scene: Scene,
  item: Item,
  x: number,
  y: number,
  options: SnapOptions,
): { x_mm: number; y_mm: number } {
  const { x_mm, y_mm } = snapWithGuides(scene, item, x, y, options);
  return { x_mm, y_mm };
}

/** Like snapPosition, also saying which lines it snapped to. */
export function snapWithGuides(
  scene: Scene,
  item: Item,
  x: number,
  y: number,
  options: SnapOptions,
): { x_mm: number; y_mm: number; guides: Guide[] } {
  // A rug goes under furniture, so furniture edges do not attract it.
  const around = item.kind === "rug" ? { ...scene, items: [], obstacles: [] } : scene;
  const box = itemBounds({ ...item, x_mm: 0, y_mm: 0 });
  const halfX = box.maxX;
  const halfY = box.maxY;
  const sx = snapAxis(x, halfX, [y - halfY, y + halfY], lines(around, item.id, "x"), options);
  const x_mm = sx.value;
  const sy = snapAxis(
    y,
    halfY,
    [x_mm - halfX, x_mm + halfX],
    lines(around, item.id, "y"),
    options,
  );
  const y_mm = sy.value;
  const guides: Guide[] = [];
  if (sx.line) {
    guides.push({ axis: "x", at: sx.line.at,
      from: Math.min(sx.line.span[0], y_mm - halfY), to: Math.max(sx.line.span[1], y_mm + halfY) });
  }
  if (sy.line) {
    guides.push({ axis: "y", at: sy.line.at,
      from: Math.min(sy.line.span[0], x_mm - halfX), to: Math.max(sy.line.span[1], x_mm + halfX) });
  }
  return { x_mm, y_mm, guides };
}
