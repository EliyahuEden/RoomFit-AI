/** Unit conversion happens only here. Everything stored is millimetres. */
import type { DisplayUnit } from "./types";

const MM_PER_UNIT: Record<DisplayUnit, number> = { mm: 1, cm: 10, m: 1000 };
const DECIMALS: Record<DisplayUnit, number> = { mm: 0, cm: 1, m: 3 };

export function formatLength(mm: number, unit: DisplayUnit): string {
  const value = mm / MM_PER_UNIT[unit];
  // Positions may be half millimetres, which need one more decimal place.
  const extra = Number.isInteger(mm) ? 0 : 1;
  return String(Number(value.toFixed(DECIMALS[unit] + extra)));
}

export function withUnit(mm: number, unit: DisplayUnit): string {
  return `${formatLength(mm, unit)} ${unit}`;
}

export type ParsedLength = { ok: true; mm: number } | { ok: false; reason: string };

/**
 * Parse a typed length. It never rounds silently: input finer than `stepMm` is
 * rejected, so the stored number is always the one the user typed. Sizes step by
 * 1 mm; positions by 0.5 mm.
 */
export function parseLength(text: string, unit: DisplayUnit, stepMm = 1): ParsedLength {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "") return { ok: false, reason: "Enter a measurement." };
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(normalized)) {
    return { ok: false, reason: "Use numbers only." };
  }
  const exact = Number(normalized) * MM_PER_UNIT[unit];
  const mm = Math.round(exact / stepMm) * stepMm;
  if (Math.abs(exact - mm) > 1e-6) {
    return { ok: false, reason: `The smallest step is ${stepMm} mm.` };
  }
  return { ok: true, mm: mm === 0 ? 0 : mm };
}

export function parseLengthInRange(
  text: string,
  unit: DisplayUnit,
  range: { min: number; max: number },
  stepMm = 1,
): ParsedLength {
  const parsed = parseLength(text, unit, stepMm);
  if (!parsed.ok) return parsed;
  if (parsed.mm < range.min || parsed.mm > range.max) {
    return {
      ok: false,
      reason: `Use ${formatLength(range.min, unit)} to ${withUnit(range.max, unit)}.`,
    };
  }
  return parsed;
}
