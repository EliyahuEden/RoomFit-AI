import type { DisplayUnit } from "./types";
import { formatLength, withUnit } from "./units";

/**
 * A wall's label on the plan, shortened on walls too short on screen for the
 * full text, so labels of a niche's short walls don't run into each other.
 */
export function wallLabel(letter: string, lengthMm: number, unit: DisplayUnit, mmPerPx: number): string {
  const onScreen = lengthMm / mmPerPx;
  if (onScreen >= 100) return `${letter} · ${withUnit(lengthMm, unit)}`;
  if (onScreen >= 44) return `${letter} ${formatLength(lengthMm, unit)}`;
  return letter;
}
