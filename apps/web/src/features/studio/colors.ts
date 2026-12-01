import { finishOf, type Catalog } from "@/lib/catalog";
import type { Item, ItemKind } from "@/lib/scene/types";
import { mix } from "@/lib/three/materials";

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
export const ACCENT_COLOR = "#55634a";
export const EDGE_COLOR = "#303532";
export const OBSTACLE_COLOR = "#9a958a";
export const DOOR_COLOR = "#a17c57";
export const WINDOW_COLOR = "#a9c3cf";

/**
 * An item's fill on plans: its finish, lifted toward paper so the ink labels on
 * it stay readable (checked for every finish in design-tokens.test.ts), or the
 * kind's colour when it has none.
 */
export function planFill(item: Pick<Item, "kind" | "appearance">, catalog: Catalog | null): string {
  const finish = finishOf(catalog, item.appearance ?? null);
  return finish ? mix(finish.color, PLAN_PAPER, PLAN_LIFT) : (ITEM_FILLS[item.kind] ?? ITEM_FILLS.other);
}

export const PLAN_PAPER = "#fcfaf5";
export const PLAN_LIFT = 0.55;
