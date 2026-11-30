import type { CheckName, Report } from "@/lib/scene/types";

import type { Freshness } from "./useLiveValidation";

export const CHECK_LABELS: Record<CheckName, string> = {
  item_overlap: "Furniture overlapping",
  room_boundary: "Inside the walls",
  ceiling_height: "Below the ceiling",
  door_swing: "Door swing",
  access_clearance: "Space to use each item",
  walkway_path: "Walking routes from a door",
  tight_fit: "Fits too tight to trust",
  windows_and_fixed_obstacles: "All doors, windows and fixed obstacles entered",
};

export type Tone = "conflict" | "caution" | "ok" | "neutral";

/** One headline for the report. It never claims more than the checks support. */
export function headline(report: Report, freshness: Freshness): { text: string; tone: Tone } {
  if (freshness === "checking") return { text: "Checking…", tone: "neutral" };
  if (freshness === "unavailable") return { text: "Can’t check right now", tone: "caution" };
  const errors = report.issues.filter((issue) => issue.severity === "error").length;
  switch (report.status) {
    case "invalid":
      return { text: `${errors} ${errors === 1 ? "conflict" : "conflicts"}`, tone: "conflict" };
    case "partially_verified":
      // Never "fits": either something was not checked or a warning needs attention.
      return report.checks_not_performed.length
        ? { text: "No conflicts · partly checked", tone: "caution" }
        : { text: "No conflicts · needs review", tone: "caution" };
    case "valid":
      return { text: "Passed all checks", tone: "ok" };
    case "unknown":
      return { text: "Fit unknown", tone: "caution" };
  }
}

export const TONE_CLASSES: Record<Tone, string> = {
  conflict: "bg-conflict-wash text-conflict",
  caution: "bg-caution-wash text-caution",
  ok: "bg-accent-wash text-accent",
  neutral: "bg-wash text-muted",
};

export const TONE_MARKS: Record<Tone, string> = {
  conflict: "✕",
  caution: "!",
  ok: "✓",
  neutral: "…",
};
