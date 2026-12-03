import type { Scene } from "./types";

/** The shortest turn from one angle to another, in degrees (-180 to 180). */
export function turnBetween(from: number, to: number) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * The scene part of the way (k, 0 to 1) from `from` to `to`: each piece in both
 * slides and turns the short way round; pieces only in `to` are where `to` has
 * them. Everything but position and rotation is `to`'s, so sizes, looks and
 * the room never show a value neither scene holds. For drawing only: an
 * in-between scene is never checked, saved or edited.
 */
export function blendScenes(from: Scene, to: Scene, k: number): Scene {
  if (k >= 1) return to;
  const before = new Map(from.items.map((item) => [item.id, item]));
  return {
    ...to,
    items: to.items.map((item) => {
      const was = before.get(item.id);
      if (!was) return item;
      const rotation = was.rotation_deg + turnBetween(was.rotation_deg, item.rotation_deg) * k;
      return {
        ...item,
        x_mm: was.x_mm + (item.x_mm - was.x_mm) * k,
        y_mm: was.y_mm + (item.y_mm - was.y_mm) * k,
        rotation_deg: ((rotation % 360) + 360) % 360,
      };
    }),
  };
}

/** Exponential ease-out, the motion token used across the app. */
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
