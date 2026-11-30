/** Build room outlines from the measurements a person actually takes. */
import type { Point } from "./types";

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
