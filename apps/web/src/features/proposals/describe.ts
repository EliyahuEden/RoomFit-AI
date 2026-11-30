/** Say what a change does, from the scenes themselves, not from anyone's summary of them. */
import type { Change } from "@/lib/api";
import type { DisplayUnit, Item } from "@/lib/scene/types";
import { formatLength, withUnit } from "@/lib/scene/units";

const position = (item: Item, unit: DisplayUnit) =>
  `${formatLength(item.x_mm, unit)}, ${withUnit(item.y_mm, unit)}`;

const size = (item: Item, unit: DisplayUnit) =>
  [item.width_mm, item.depth_mm, item.height_mm].map((mm) => formatLength(mm, unit)).join(" × ") +
  ` ${unit}`;

export function describeChange(change: Change, unit: DisplayUnit): string {
  const { before, after, name } = change;
  switch (change.kind) {
    case "added":
      return `Add ${name} (${size(after!, unit)}) with its centre at ${position(after!, unit)}.`;
    case "removed":
      return `Remove ${name} from the room.`;
    case "resized":
      return `Resize ${name} from ${size(before!, unit)} to ${size(after!, unit)}.`;
    case "moved": {
      const parts = [];
      if (before!.x_mm !== after!.x_mm || before!.y_mm !== after!.y_mm) {
        parts.push(`move its centre from ${position(before!, unit)} to ${position(after!, unit)}`);
      }
      if (before!.rotation_deg !== after!.rotation_deg) {
        parts.push(`turn it from ${before!.rotation_deg}° to ${after!.rotation_deg}°`);
      }
      return `${name}: ${parts.join(" and ")}.`;
    }
  }
}

/** Old footprints to draw faintly under the preview, with where each one went. */
export function ghostsOf(changes: Change[]) {
  const ghosts = new Map<string, { before: Item; after: Item | null }>();
  for (const change of changes) {
    if (change.before) ghosts.set(change.item_id, { before: change.before, after: change.after });
  }
  return [...ghosts.values()];
}

export type Ghost = ReturnType<typeof ghostsOf>[number];
