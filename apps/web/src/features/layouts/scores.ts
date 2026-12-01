import type { ThumbnailPlan } from "@/features/projects/PlanThumbnail";
import type { LayoutOption, LayoutResponse, LayoutScores } from "@/lib/api";
import { footprint } from "@/lib/scene/footprint";
import { onWall, wallInfos } from "@/lib/scene/openings";
import type { DisplayUnit, Scene } from "@/lib/scene/types";
import { formatLength, withUnit } from "@/lib/scene/units";

/** What a layout can be ordered by. Each is one measurement, never a blend. */
export type ScoreKey = "open" | "access" | "window";

export const SCORE_LABELS: Record<ScoreKey, string> = {
  open: "Most open floor",
  access: "Most room around furniture",
  window: "Desk nearest a window",
};

export function scoreLines(scores: LayoutScores, unit: DisplayUnit) {
  const lines: { key: ScoreKey; label: string; value: string }[] = [
    {
      key: "open",
      label: "Largest clear floor",
      value: scores.open_floor_area_mm2
        ? `${formatLength(scores.open_floor_width_mm, unit)} × ${withUnit(scores.open_floor_depth_mm, unit)}`
        : "None",
    },
  ];
  if (scores.least_spare_access_mm !== null) {
    lines.push({
      key: "access",
      label: "Least extra access space",
      value:
        scores.least_spare_access_mm >= 1000
          ? `${withUnit(1000, unit)} or more`
          : withUnit(scores.least_spare_access_mm, unit),
    });
  }
  if (scores.desk_to_window_mm !== null) {
    lines.push({
      key: "window",
      label: "Desk to window",
      value: withUnit(scores.desk_to_window_mm, unit),
    });
  }
  return lines;
}

/** Order options by one measurement. Ties keep the server's order. */
export function ordered(options: LayoutOption[], by: ScoreKey): LayoutOption[] {
  const value = (o: LayoutOption) => {
    const s = o.scores;
    if (by === "open") return -s.open_floor_area_mm2;
    if (by === "access") return -(s.least_spare_access_mm ?? -Infinity);
    return s.desk_to_window_mm ?? Infinity;
  };
  return options
    .map((option, index) => ({ option, index }))
    .sort((a, b) => value(a.option) - value(b.option) || a.index - b.index)
    .map(({ option }) => option);
}

/** The orderings that mean something for these options. */
export function usefulKeys(options: LayoutOption[]): ScoreKey[] {
  const keys: ScoreKey[] = ["open"];
  if (options.some((o) => o.scores.least_spare_access_mm !== null)) keys.push("access");
  if (options.some((o) => o.scores.desk_to_window_mm !== null)) keys.push("window");
  return keys;
}

export const planOf = (scene: Scene): ThumbnailPlan => ({
  outline: scene.room.vertices.map((v) => [v.x_mm, v.y_mm]),
  openings: scene.room.openings.map((opening) => {
    const wall = wallInfos(scene.room)[opening.wall_index]!;
    return {
      kind: opening.kind,
      from: onWall(wall, opening.offset_mm),
      to: onWall(wall, opening.offset_mm + opening.width_mm),
    };
  }),
  items: [...scene.items, ...scene.obstacles].map((thing) => ({
    kind: "kind" in thing && thing.kind in KIND_FALLBACK ? thing.kind : "other",
    corners: footprint(thing),
  })),
});

const KIND_FALLBACK: Record<string, true> = {
  bed: true, wardrobe: true, desk: true, chair: true, sofa: true, table: true,
  storage: true, rug: true, other: true,
};

/** One plain sentence for the outcome, worded per plan D5. */
export function outcomeText(result: LayoutResponse): string {
  const n = result.options.length;
  if (result.outcome === "found") {
    return n === 1
      ? "One layout found with no conflicts."
      : `${n} different layouts found, each with no conflicts.`;
  }
  if (result.outcome === "proven_infeasible") return "No layout can work in this room as it is.";
  return "No layout was found.";
}
