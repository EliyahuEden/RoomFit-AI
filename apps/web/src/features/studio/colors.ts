import type { ItemKind } from "@/lib/scene/types";

/** Muted fills shared by the plan and the 3D view, so an item looks like itself in both. */
export const ITEM_FILLS: Record<ItemKind, string> = {
  bed: "#cdd8d3",
  wardrobe: "#d9ccb6",
  desk: "#c9d3df",
  chair: "#d6cfdc",
  sofa: "#dccdc5",
  table: "#d3d6bf",
  storage: "#d5d1c6",
  rug: "#c4a98f",
  other: "#d9d6cd",
};

export const CONFLICT_COLOR = "#c8492c";
export const ACCENT_COLOR = "#1d5a86";
export const EDGE_COLOR = "#3b3d37";
export const OBSTACLE_COLOR = "#8c8a80";
export const DOOR_COLOR = "#8a6a45";
export const WINDOW_COLOR = "#7fb3d5";
