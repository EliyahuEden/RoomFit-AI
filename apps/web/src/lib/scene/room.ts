/** Build room outlines from the measurements a person actually takes. */
import { openingProblem } from "./openings";
import { LIMITS, type Point, type Room } from "./types";

export type NotchCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export function rectangle(width: number, depth: number): Point[] {
  return toPoints([
    [0, 0],
    [width, 0],
    [width, depth],
    [0, depth],
  ]);
}

/** A rectangle with one rectangular corner removed. */
export function lShape(
  width: number,
  depth: number,
  notchWidth: number,
  notchDepth: number,
  corner: NotchCorner,
): Point[] {
  // Built with the notch at the top right, then mirrored into place.
  const base: [number, number][] = [
    [0, 0],
    [width - notchWidth, 0],
    [width - notchWidth, notchDepth],
    [width, notchDepth],
    [width, depth],
    [0, depth],
  ];
  const mirrorX = corner.endsWith("left");
  const mirrorY = corner.startsWith("bottom");
  return toPoints(base.map(([x, y]) => [mirrorX ? width - x : x, mirrorY ? depth - y : y]));
}

const toPoints = (pairs: [number, number][]): Point[] =>
  pairs.map(([x_mm, y_mm]) => ({ x_mm, y_mm }));

export type RoomShape =
  | { shape: "rectangle"; width: number; depth: number }
  | {
      shape: "l";
      width: number;
      depth: number;
      notchWidth: number;
      notchDepth: number;
      corner: NotchCorner;
    };

const CORNERS: NotchCorner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

const same = (a: Point[], b: Point[]) =>
  a.length === b.length && a.every((p, i) => p.x_mm === b[i]!.x_mm && p.y_mm === b[i]!.y_mm);

/**
 * Recover the measurements a room was built from. Only outlines produced by
 * `rectangle` or `lShape` are recognised, so rebuilding with new measurements
 * keeps every wall's index, and with it every door and window's wall.
 */
export function describeOutline(vertices: Point[]): RoomShape | null {
  const width = Math.max(...vertices.map((p) => p.x_mm));
  const depth = Math.max(...vertices.map((p) => p.y_mm));
  if (vertices.length === 4) {
    return same(vertices, rectangle(width, depth)) ? { shape: "rectangle", width, depth } : null;
  }
  const inner = vertices.find(
    (p) => p.x_mm !== 0 && p.x_mm !== width && p.y_mm !== 0 && p.y_mm !== depth,
  );
  if (vertices.length !== 6 || !inner) return null;
  for (const corner of CORNERS) {
    const notchWidth = corner.endsWith("left") ? inner.x_mm : width - inner.x_mm;
    const notchDepth = corner.startsWith("bottom") ? depth - inner.y_mm : inner.y_mm;
    if (same(vertices, lShape(width, depth, notchWidth, notchDepth, corner))) {
      return { shape: "l", width, depth, notchWidth, notchDepth, corner };
    }
  }
  return null;
}

export function outlineOf(shape: RoomShape): Point[] {
  return shape.shape === "rectangle"
    ? rectangle(shape.width, shape.depth)
    : lShape(shape.width, shape.depth, shape.notchWidth, shape.notchDepth, shape.corner);
}

/** Problems with the measurements themselves, or null. Mirrors the API's rules. */
export function shapeProblem(shape: RoomShape): string | null {
  const side = LIMITS.roomSide;
  const sides = shape.shape === "l"
    ? [shape.width, shape.depth, shape.notchWidth, shape.notchDepth]
    : [shape.width, shape.depth];
  if (sides.some((mm) => mm < side.min || mm > side.max)) {
    return "Every wall must be between 30 cm and 100 m long.";
  }
  if (
    shape.shape === "l" &&
    (shape.width - shape.notchWidth < side.min || shape.depth - shape.notchDepth < side.min)
  ) {
    return "The cut-out must leave at least 30 cm of room on each side.";
  }
  return null;
}

/**
 * What would break if the room took new measurements. Furniture is never moved:
 * anything left outside is reported by the fit check after the change.
 */
export function roomEditProblems(room: Room, vertices: Point[], ceiling: number): string[] {
  const resized: Room = { ...room, vertices, ceiling_height_mm: ceiling };
  return room.openings.flatMap((opening) => {
    const problem = openingProblem(resized, opening);
    return problem ? [`${opening.name}: ${problem}`] : [];
  });
}
