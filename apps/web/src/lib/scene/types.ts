import type { components } from "../api-types";

type Schemas = components["schemas"];

export type Scene = Schemas["SceneDocument-Output"];
export type Room = Schemas["Room-Output"];
export type Point = Schemas["Point"];
export type Item = Schemas["FurnitureItem-Output"];
export type ItemKind = Schemas["ItemKind"];
export type Obstacle = Schemas["Obstacle"];
export type ObstacleKind = Schemas["ObstacleKind"];
export type Door = Schemas["Door"];
export type Window = Schemas["Window"];
export type Opening = Room["openings"][number];
export type Rules = Schemas["Rules"];
export type Budget = Schemas["Budget-Output"];
export type AccessRequirement = Schemas["AccessRequirement"];
export type Face = Schemas["Face"];
export type DisplayUnit = Schemas["DisplayUnit"];
export type Report = Schemas["ValidationReport"];
export type Issue = Schemas["ValidationIssue"];
export type CheckName = Schemas["Check"];
export type ProjectSummary = Schemas["ProjectSummary"];
export type ProjectDetail = Schemas["ProjectDetail"];

/** Mirrors the API limits so the UI can explain them before a request fails. */
export const LIMITS = {
  footprint: { min: 10, max: 20_000 },
  height: { min: 10, max: 10_000 },
  rugHeight: { min: 10, max: 50 },
  elevation: { min: 0, max: 10_000 },
  ceiling: { min: 1_500, max: 10_000 },
  roomSide: { min: 300, max: 100_000 },
  openingWidth: { min: 100, max: 10_000 },
  wallOffset: { min: 0, max: 100_000 },
  accessDepth: { min: 50, max: 3_000 },
  walkway: { min: 300, max: 1_500 },
  fitMargin: { min: 0, max: 100 },
  windowZone: { min: 0, max: 500 },
  trackDepth: { min: 0, max: 300 },
  items: 200,
  obstacles: 50,
  openings: 20,
  accessPerItem: 6,
  nameLength: 80,
} as const;

/** Starting planning preferences for a new room. Not building or safety rules. */
export const DEFAULT_RULES: Rules = {
  walkway_width_mm: 600,
  fit_margin_mm: 10,
  window_clearance_mm: 100,
};
