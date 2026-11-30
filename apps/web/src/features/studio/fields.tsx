"use client";

import { useId } from "react";

import type { DisplayUnit } from "@/lib/scene/types";
import { parseLengthInRange } from "@/lib/scene/units";

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="field"
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A free-text measurement in a form that is submitted as a whole. */
export function DraftField({
  label,
  unit,
  value,
  onChange,
}: {
  label: string;
  unit: DisplayUnit;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label} ({unit})
      </label>
      <input
        id={id}
        className="field"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

type Spec = {
  label: string;
  text: string;
  range: { min: number; max: number };
};

/** Parse several typed measurements; report the first problem with its label. */
export function readMeasurements<K extends string>(
  unit: DisplayUnit,
  specs: Record<K, Spec>,
): { ok: true; mm: Record<K, number> } | { ok: false; reason: string } {
  const mm = {} as Record<K, number>;
  for (const key of Object.keys(specs) as K[]) {
    const { label, text, range } = specs[key];
    const parsed = parseLengthInRange(text, unit, range);
    if (!parsed.ok) return { ok: false, reason: `${label}: ${parsed.reason}` };
    mm[key] = parsed.mm;
  }
  return { ok: true, mm };
}
