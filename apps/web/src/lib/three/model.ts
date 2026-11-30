/**
 * Mapping from plan space to the 3D scene, in metres:
 * plan x -> world X, plan y -> world Z, height -> world Y.
 */
import type { Item, ItemKind } from "../scene/types";

export const MM = 0.001;

export function itemTransform(
  item: Pick<Item, "x_mm" | "y_mm" | "rotation_deg"> & { elevation_mm?: number },
) {
  return {
    position: [item.x_mm * MM, (item.elevation_mm ?? 0) * MM, item.y_mm * MM] as [
      number,
      number,
      number,
    ],
    // Plan rotation is clockwise seen from above; three.js Y rotation is counter-clockwise.
    rotationY: (-item.rotation_deg * Math.PI) / 180,
  };
}

/**
 * How far the camera must be so a sphere of `radius` fits the view. A narrow
 * panel is limited by its horizontal angle, so the aspect ratio matters.
 */
export function framingDistance(radius: number, verticalFovDeg: number, aspect: number): number {
  const vertical = (verticalFovDeg * Math.PI) / 360;
  const horizontal = Math.atan(Math.tan(vertical) * aspect);
  return radius / Math.sin(Math.min(vertical, horizontal));
}

/** A box in the item's local space: size and centre, in metres. */
export type Part = { size: [number, number, number]; center: [number, number, number] };

/**
 * Simple parametric shapes. Every part stays inside the item's measured
 * width x height x depth envelope, and together they reach all of its faces, so
 * the model never looks smaller or larger than what the engine checks.
 */
export function furnitureParts(
  kind: ItemKind,
  widthMm: number,
  depthMm: number,
  heightMm: number,
): Part[] {
  const w = widthMm * MM;
  const d = depthMm * MM;
  const h = heightMm * MM;

  /** Build from min/max extents; x and z are centred on the item, y starts at the floor. */
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Part => ({
    size: [x1 - x0, y1 - y0, z1 - z0],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  });
  const left = -w / 2;
  const right = w / 2;
  const back = -d / 2;
  const front = d / 2;

  const legs = (height: number): Part[] => {
    const t = Math.min(0.06, w / 4, d / 4);
    return [
      box(left, left + t, 0, height, back, back + t),
      box(right - t, right, 0, height, back, back + t),
      box(left, left + t, 0, height, front - t, front),
      box(right - t, right, 0, height, front - t, front),
    ];
  };

  switch (kind) {
    case "desk":
    case "table": {
      const top = Math.min(0.04, h / 4);
      return [box(left, right, h - top, h, back, front), ...legs(h - top)];
    }
    case "chair": {
      const seat = h * 0.48;
      return [
        ...legs(seat - 0.05 * h),
        box(left, right, seat - 0.05 * h, seat, back, front),
        box(left, right, seat, h, back, back + d * 0.12),
      ];
    }
    case "bed":
      return [
        box(left, right, 0, h * 0.5, back, front),
        box(left, right, h * 0.5, h * 0.82, back + d * 0.05, front),
        box(left, right, h * 0.5, h, back, back + d * 0.05), // headboard
      ];
    case "sofa":
      return [
        box(left, right, 0, h * 0.45, back, front),
        box(left, right, h * 0.45, h, back, back + d * 0.25),
        box(left, left + w * 0.1, h * 0.45, h * 0.68, back + d * 0.25, front),
        box(right - w * 0.1, right, h * 0.45, h * 0.68, back + d * 0.25, front),
      ];
    case "wardrobe": {
      // Two door fronts with a thin shadow gap between them.
      const door = d * 0.03;
      return [
        box(left, right, 0, h, back, front - door),
        box(left, -0.003, 0, h, front - door, front),
        box(0.003, right, 0, h, front - door, front),
      ];
    }
    case "rug":
    case "storage":
    case "other":
      return [box(left, right, 0, h, back, front)];
  }
}
