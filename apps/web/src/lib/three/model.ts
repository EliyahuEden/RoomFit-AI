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

/**
 * How a part is coloured: `main` is the finish, `shade` and `light` are darker
 * and lighter versions of it; the others are fixed materials (bedding, metal
 * fittings, a lampshade) that stay the same whatever the finish.
 */
export type Tone = "main" | "shade" | "light" | "bedding" | "metal" | "lampshade";

/**
 * A solid in the item's local space: bounding size and centre, in metres. A
 * cylinder fills its bounding box (an ellipse if the box is not square) along
 * `axis`.
 */
export type Part = {
  size: [number, number, number];
  center: [number, number, number];
  tone?: Tone;
  form?: "box" | "cylinder";
  axis?: "x" | "y" | "z";
  /** Drawn in this colour instead of the finish's (built models set their own). */
  color?: string;
};

/**
 * Parametric models. Every part stays inside the item's measured width x
 * height x depth envelope, and together they reach all of its faces, so the
 * model never looks smaller or larger than what the engine checks. `shape`
 * names a catalog family's model; without one (or an unknown one), the item's
 * kind decides.
 */
export function furnitureParts(
  kind: ItemKind,
  widthMm: number,
  depthMm: number,
  heightMm: number,
  shape?: string | null,
): Part[] {
  const w = widthMm * MM;
  const d = depthMm * MM;
  const h = heightMm * MM;

  /** Build from min/max extents; x and z are centred on the item, y starts at the floor. */
  const box = (
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    tone: Tone = "main", extra: Partial<Part> = {},
  ): Part => ({
    size: [x1 - x0, y1 - y0, z1 - z0],
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    tone,
    ...extra,
  });
  const cylinder = (
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    tone: Tone = "main", axis: "x" | "y" | "z" = "y",
  ) => box(x0, x1, y0, y1, z0, z1, tone, { form: "cylinder", axis });
  const left = -w / 2;
  const right = w / 2;
  const back = -d / 2;
  const front = d / 2;
  /** A thickness that never takes more than `share` of the smallest side. */
  const thick = (metres: number, share = 0.25) => Math.min(metres, w * share, d * share, h * share);

  const legs = (height: number, size = 0.06, tone: Tone = "main", inset = 0): Part[] => {
    const t = Math.min(size, w / 4, d / 4);
    const i = Math.min(inset, w / 4 - t / 2, d / 4 - t / 2);
    return [
      box(left + i, left + i + t, 0, height, back + i, back + i + t, tone),
      box(right - i - t, right - i, 0, height, back + i, back + i + t, tone),
      box(left + i, left + i + t, 0, height, front - i - t, front - i, tone),
      box(right - i - t, right - i, 0, height, front - i - t, front - i, tone),
    ];
  };
  /** Stacked drawer fronts in the slab between y0 and y1, flush with the front. */
  const drawerFronts = (x0: number, x1: number, y0: number, y1: number, count: number) => {
    const gap = Math.min(0.004, (y1 - y0) / (count * 8), (x1 - x0) / 8);
    const t = Math.min(0.02, d * 0.05);
    const each = (y1 - y0) / count;
    return Array.from({ length: count }, (_, n) =>
      box(x0 + gap, x1 - gap, y0 + n * each + gap, y0 + (n + 1) * each - gap, front - t, front, "light"),
    );
  };
  /** Door fronts side by side, flush with the front. */
  const doorFronts = (y0: number, y1: number, count: number, tone: Tone = "main") => {
    const t = Math.min(0.02, d * 0.03);
    const gap = Math.min(0.003, w / (count * 8));
    const each = w / count;
    return Array.from({ length: count }, (_, n) =>
      box(left + n * each + (n ? gap : 0), left + (n + 1) * each - (n < count - 1 ? gap : 0),
        y0, y1, front - t, front, tone),
    );
  };
  const sofa = (seats: number, rounded: boolean): Part[] => {
    const leg = h * 0.1;
    const seat = h * 0.45;
    const armTop = h * 0.7;
    const arm = Math.min(w * 0.14, 0.2);
    const backDepth = d * 0.22;
    const parts = [
      ...legs(leg, 0.05, "shade", 0.02),
      box(left, right, leg, seat, back, front),
      box(left + arm, right - arm, seat, h, back, back + backDepth),
    ];
    if (rounded) {
      const r = Math.min(arm, armTop - seat);
      parts.push(
        box(left, left + arm, seat, armTop - r / 2, back, front),
        box(right - arm, right, seat, armTop - r / 2, back, front),
        cylinder(left, left + arm, armTop - r, armTop, back, front, "main", "z"),
        cylinder(right - arm, right, armTop - r, armTop, back, front, "main", "z"),
      );
    } else {
      parts.push(
        box(left, left + arm, seat, armTop, back, front),
        box(right - arm, right, seat, armTop, back, front),
      );
    }
    const span = (w - 2 * arm) / seats;
    const gap = Math.min(0.006, span / 10);
    for (let n = 0; n < seats; n++) {
      const x0 = left + arm + n * span + gap;
      const x1 = left + arm + (n + 1) * span - gap;
      parts.push(box(x0, x1, seat, seat + h * 0.12, back + backDepth, front, "light"));
      parts.push(box(x0, x1, seat + h * 0.12, h * 0.92, back + backDepth, back + backDepth + d * 0.14, "light"));
    }
    return parts;
  };

  switch (shape) {
    case "bed-panel":
    case "bed-platform": {
      const platform = shape === "bed-platform";
      const base = h * (platform ? 0.28 : 0.32);
      const mattress = h * (platform ? 0.58 : 0.55);
      const board = d * (platform ? 0.035 : 0.05);
      const inset = Math.min(0.03, w * 0.04);
      const pillowDepth = Math.min(0.4, d * 0.18);
      const pillows = w > 1.2 ? 2 : 1;
      const pillowSpan = (w - 2 * inset) / pillows;
      return [
        platform
          ? box(left, right, 0, base, back, front)
          : box(left + inset, right - inset, h * 0.08, base, back, front - inset),
        ...(platform ? [] : legs(base, 0.07, "main")),
        box(left + inset, right - inset, base, mattress, back + board, front - inset, "bedding"),
        box(left, right, base, h, back, back + board),
        ...Array.from({ length: pillows }, (_, n) =>
          box(left + inset + n * pillowSpan + 0.03 * pillowSpan,
            left + inset + (n + 1) * pillowSpan - 0.03 * pillowSpan,
            mattress, mattress + (h - mattress) * 0.3,
            back + board + 0.02 * d, back + board + pillowDepth, "bedding"),
        ),
        // A throw across the foot of the bed.
        box(left + inset, right - inset, mattress, mattress + Math.min(0.01, h * 0.02),
          front - inset - d * 0.25, front - inset, "light"),
      ];
    }
    case "drawer-unit": {
      const plinth = thick(0.05, 0.1);
      const count = Math.max(1, Math.min(5, Math.round((h - plinth) / 0.2)));
      return [
        box(left, right, plinth, h, back, front - Math.min(0.02, d * 0.05)),
        box(left + thick(0.02), right - thick(0.02), 0, plinth, back, front - thick(0.03), "shade"),
        ...drawerFronts(left, right, plinth, h, count),
      ];
    }
    case "wardrobe-hinged": {
      const plinth = thick(0.06, 0.1);
      const doors = Math.max(1, Math.min(4, Math.round(w / 0.5)));
      return [
        box(left, right, 0, h, back, front - Math.min(0.02, d * 0.03)),
        ...doorFronts(plinth, h, doors),
        box(left, right, 0, plinth, front - Math.min(0.02, d * 0.03), front, "shade"),
      ];
    }
    case "wardrobe-sliding": {
      const t = Math.min(0.02, d * 0.03);
      const panel = w / 2 + Math.min(0.03, w * 0.05);
      return [
        box(left, right, 0, h, back, front - 2 * t),
        box(left, left + panel, 0, h, front - 2 * t, front - t, "light"),
        box(right - panel, right, 0, h, front - t, front, "main"),
      ];
    }
    case "bookcase": {
      const t = thick(0.018, 0.2);
      const shelves = Math.max(1, Math.floor(h / 0.36));
      const step = (h - t) / shelves;
      const parts = [
        box(left, left + t, 0, h, back, front),
        box(right - t, right, 0, h, back, front),
        box(left + t, right - t, 0, h, back, back + Math.min(0.008, d * 0.05), "shade"),
      ];
      for (let n = 0; n <= shelves; n++) {
        const y = Math.min(n * step, h - t);
        parts.push(box(left + t, right - t, y, y + t, back, front));
        if (n < shelves) {
          // A row of books on alternating sides, in the shelf's lower part.
          const span = (w - 2 * t) * 0.45;
          const x0 = n % 2 ? right - t - span : left + t;
          parts.push(box(x0, x0 + span, y + t, y + t + (step - t) * 0.7,
            back + Math.min(0.008, d * 0.05), back + (front - back) * 0.85,
            n % 2 ? "shade" : "light"));
        }
      }
      return parts;
    }
    case "media-unit": {
      const leg = h * 0.18;
      return [
        ...legs(leg, 0.03, "metal", 0.03),
        box(left, right, leg, h, back, front - Math.min(0.02, d * 0.05)),
        ...doorFronts(leg + 0.004 * h, h - 0.004 * h, Math.max(2, Math.min(4, Math.round(w / 0.6))), "light"),
      ];
    }
    case "sofa-square":
      return sofa(w > 2.0 ? 3 : 2, false);
    case "sofa-rounded":
      return sofa(w > 2.0 ? 3 : 2, true);
    case "armchair":
      return sofa(1, true);
    case "table-low": {
      const top = thick(0.035);
      const shelf = h * 0.25;
      return [
        box(left, right, h - top, h, back, front),
        ...legs(h - top, 0.04, "main"),
        box(left + thick(0.04), right - thick(0.04), shelf, shelf + top * 0.6,
          back + thick(0.04), front - thick(0.04), "shade"),
      ];
    }
    case "table-four-leg":
    case "desk-four-leg": {
      const top = thick(0.035);
      const apron = Math.min(0.08, h * 0.12);
      const leg = Math.min(0.05, w / 4, d / 4);
      return [
        box(left, right, h - top, h, back, front),
        box(left + leg, right - leg, h - top - apron, h - top, back + leg * 0.3, back + leg * 0.8, "shade"),
        ...legs(h - top, shape === "desk-four-leg" ? 0.04 : 0.06, "main", 0.02),
      ];
    }
    case "table-round": {
      const top = thick(0.035);
      const column = Math.min(0.1, w * 0.12, d * 0.12);
      return [
        cylinder(left, right, h - top, h, back, front),
        cylinder(-column / 2, column / 2, 0.03 * h, h - top, -column / 2, column / 2, "shade"),
        cylinder(left + w * 0.25, right - w * 0.25, 0, 0.03 * h, back + d * 0.25, front - d * 0.25, "shade"),
      ];
    }
    case "desk-pedestal": {
      const top = thick(0.03);
      const pedestal = Math.min(0.42, w * 0.35);
      return [
        box(left, right, h - top, h, back, front),
        box(right - pedestal, right, 0, h - top, back, front - Math.min(0.02, d * 0.05)),
        ...drawerFronts(right - pedestal, right, 0.02 * h, h - top, 3),
        box(left, left + Math.min(0.04, w / 6), 0, h - top, back, back + Math.min(0.05, d / 4)),
        box(left, left + Math.min(0.04, w / 6), 0, h - top, front - Math.min(0.05, d / 4), front),
        box(left, right - pedestal, h * 0.55, h * 0.75, back, back + Math.min(0.015, d / 10), "shade"),
      ];
    }
    case "chair-dining": {
      const seat = h * 0.53;
      const pad = h * 0.05;
      return [
        ...legs(seat - pad, 0.035, "main"),
        box(left, right, seat - pad, seat, back, front),
        box(left, left + Math.min(0.035, w / 4), seat, h, back, back + Math.min(0.035, d / 4)),
        box(right - Math.min(0.035, w / 4), right, seat, h, back, back + Math.min(0.035, d / 4)),
        box(left, right, h * 0.78, h, back, back + Math.min(0.03, d / 5), "main"),
      ];
    }
    case "chair-office": {
      const seat = h * 0.46;
      const base = h * 0.06;
      const column = Math.min(0.025, w / 8, d / 8);
      return [
        cylinder(left, right, 0, base, back, front, "metal"),
        cylinder(-column, column, base, seat - h * 0.08, -column, column, "metal"),
        box(left + w * 0.1, right - w * 0.1, seat - h * 0.08, seat, back + d * 0.1, front - d * 0.05),
        box(left + w * 0.14, right - w * 0.14, seat + h * 0.06, h, back + d * 0.1, back + d * 0.2),
        box(left + w * 0.06, left + w * 0.1, seat, seat + h * 0.2, back + d * 0.25, front - d * 0.2, "metal"),
        box(right - w * 0.1, right - w * 0.06, seat, seat + h * 0.2, back + d * 0.25, front - d * 0.2, "metal"),
      ];
    }
    case "floor-lamp": {
      const shadeStart = h * 0.72;
      const pole = Math.min(0.025, w / 8, d / 8);
      return [
        cylinder(left + w * 0.2, right - w * 0.2, 0, Math.min(0.025, h * 0.05), back + d * 0.2, front - d * 0.2),
        cylinder(-pole / 2, pole / 2, Math.min(0.025, h * 0.05), shadeStart, -pole / 2, pole / 2, "metal"),
        cylinder(left, right, shadeStart, h, back, front, "lampshade"),
      ];
    }
    case "rug":
      return [box(left, right, 0, h, back, front)];
  }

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
        box(left, right, h * 0.5, h * 0.82, back + d * 0.05, front, "bedding"),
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

/** The model names the catalog uses; each has its own case above. */
export const SHAPES = [
  "bed-panel", "bed-platform", "drawer-unit", "wardrobe-hinged", "wardrobe-sliding",
  "bookcase", "media-unit", "sofa-square", "sofa-rounded", "armchair", "table-low",
  "table-four-leg", "desk-four-leg", "table-round", "desk-pedestal", "chair-dining",
  "chair-office", "floor-lamp", "rug",
] as const;
