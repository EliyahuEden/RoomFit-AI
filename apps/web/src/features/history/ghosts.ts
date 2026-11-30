import type { Ghost } from "@/features/proposals/describe";
import type { Item } from "@/lib/scene/types";

const moved = (a: Item, b: Item) =>
  a.x_mm !== b.x_mm ||
  a.y_mm !== b.y_mm ||
  a.rotation_deg !== b.rotation_deg ||
  a.width_mm !== b.width_mm ||
  a.depth_mm !== b.depth_mm;

/**
 * While viewing an older version, outline where things stand NOW, with the way
 * each would move if that version were restored.
 */
export function ghostsBetween(now: Item[], then: Item[]): Ghost[] {
  const older = new Map(then.map((item) => [item.id, item]));
  return now.flatMap((item) => {
    const other = older.get(item.id);
    if (other && !moved(item, other)) return [];
    return [{ before: item, after: other ?? null }];
  });
}
