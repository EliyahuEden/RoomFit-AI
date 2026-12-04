/** Colours and surface qualities for model parts. Pure, shared by 3D and thumbnails. */
import type { Finish } from "../catalog";
import type { Tone } from "./model";

export type Surface = { color: string; roughness: number; metalness: number };

const FIXED: Record<"bedding" | "metal" | "lampshade", Surface> = {
  bedding: { color: "#f2eee6", roughness: 0.95, metalness: 0 },
  metal: { color: "#3a3b38", roughness: 0.4, metalness: 0.6 },
  lampshade: { color: "#f1e7d0", roughness: 0.9, metalness: 0 },
};

const BY_MATERIAL: Record<Finish["material"], { roughness: number; metalness: number }> = {
  wood: { roughness: 0.62, metalness: 0 },
  paint: { roughness: 0.5, metalness: 0 },
  fabric: { roughness: 0.96, metalness: 0 },
  metal: { roughness: 0.38, metalness: 0.55 },
};

const channels = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

const toHex = (values: number[]) =>
  `#${values.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

function luminance(hex: string): number {
  return channels(hex)
    .map((v) => v / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Mix `hex` toward `target` by `amount` (0 keeps it, 1 is the target). */
export function mix(hex: string, target: string, amount: number): string {
  const a = channels(hex);
  const b = channels(target);
  return toHex(a.map((v, i) => v + (b[i]! - v) * amount));
}

/**
 * The surface of one part. `base` is the finish's colour, or the kind's plan
 * colour for items with no finish. A conflict lightly tints every part toward
 * the conflict colour, fixed materials too, so the real finish still reads; the
 * 3D view adds an outline, the floor hatch and a tag, so the problem never
 * rests on colour alone.
 * `accent`, a second colour from the user's photo, replaces the darker
 * structural parts (legs, plinths, frames, backs).
 */
/** How far a conflicted part leans toward the conflict colour: a tint, not a repaint. */
export const CONFLICT_TINT = 0.2;

export function surfaceOf(
  tone: Tone | undefined,
  base: string,
  material: Finish["material"] | null,
  conflict: string | null = null,
  accent: string | null = null,
): Surface {
  const quality = material ? BY_MATERIAL[material] : { roughness: 0.8, metalness: 0 };
  if (conflict) {
    const plain = surfaceOf(tone, base, material, null, accent);
    return { ...plain, color: mix(plain.color, conflict, CONFLICT_TINT) };
  }
  switch (tone) {
    case "bedding":
    case "metal":
    case "lampshade":
      return FIXED[tone];
    case "shade":
      return { ...quality, color: accent ?? mix(base, "#000000", 0.22) };
    case "light":
      return { ...quality, color: mix(base, "#ffffff", 0.18) };
    default:
      return { ...quality, color: base };
  }
}
