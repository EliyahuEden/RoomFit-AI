import { finishOf, type Catalog } from "@/lib/catalog";
import type { Item, ItemKind } from "@/lib/scene/types";
import { contrast, mix } from "@/lib/three/materials";

/** Muted fills shared by the plan and the 3D view, so an item looks like itself in both. */
export const ITEM_FILLS: Record<ItemKind, string> = {
  bed: "#d2d6c6",
  wardrobe: "#d9c4a6",
  desk: "#cdbfa8",
  chair: "#d9cfc1",
  sofa: "#c7ccb6",
  table: "#d6c3a6",
  storage: "#d8cfc2",
  rug: "#cbab8b",
  other: "#ddd5c8",
};

export const CONFLICT_COLOR = "#c4553a";
export const ACCENT_COLOR = "#47604f";
export const EDGE_COLOR = "#292e2c";
export const OBSTACLE_COLOR = "#9a958a";
export const DOOR_COLOR = "#ad805f";
export const WINDOW_COLOR = "#dfe2d6"; // pale daylight, sage-tinted: inside the palette

/**
 * The 3D handles in the room's own palette instead of three's red, green and
 * blue: oak slides across, sage slides deep, graphite turns, and the handle
 * under the pointer warms to a brighter oak.
 */
export const GIZMO_COLORS = { x: "#ad805f", y: "#292e2c", z: "#47604f", active: "#e0a46c" } as const;

export const PLAN_PAPER = "#fbf9f5";
export const PLAN_LIFT = 0.55;
/** The ink plan labels are drawn in (--color-ink). */
export const PLAN_INK = "#292e2c";

/**
 * An item's fill on plans: its colour lifted toward paper so the ink labels on
 * it stay readable, or the kind's colour when it has none. Catalog finishes all
 * pass at PLAN_LIFT (design-tokens.test.ts); a colour from a photo can be
 * anything, so it is lifted further until the label reads at 4.5:1.
 */
export function planFill(item: Pick<Item, "kind" | "appearance">, catalog: Catalog | null): string {
  const finish = finishOf(catalog, item.appearance ?? null);
  if (!finish) return ITEM_FILLS[item.kind] ?? ITEM_FILLS.other;
  return readableFill(finish.color);
}

export function readableFill(color: string): string {
  for (let lift = PLAN_LIFT; lift < 1; lift += 0.05) {
    const fill = mix(color, PLAN_PAPER, lift);
    if (contrast(PLAN_INK, fill) >= 4.5) return fill;
  }
  return PLAN_PAPER;
}
