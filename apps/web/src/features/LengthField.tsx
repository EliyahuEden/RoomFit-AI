"use client";

import { useId, useState } from "react";

import type { DisplayUnit } from "@/lib/scene/types";
import { formatLength, parseLengthInRange } from "@/lib/scene/units";

type Props = {
  label: string;
  valueMm: number;
  unit: DisplayUnit;
  range: { min: number; max: number };
  /** Smallest accepted step in millimetres: 1 for sizes, 0.5 for centre positions. */
  stepMm?: number;
  onCommit: (mm: number) => void;
};

/** Edits a stored measurement. Commits on Enter or blur; Escape reverts. */
export function LengthField({ label, valueMm, unit, range, stepMm, onCommit }: Props) {
  const id = useId();
  // null means "not being edited": show the stored value.
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? null : parseLengthInRange(draft, unit, range, stepMm);
  const problem = parsed && !parsed.ok ? parsed.reason : null;

  const finish = () => {
    if (parsed?.ok) onCommit(parsed.mm);
    if (!problem) setDraft(null);
  };

  return (
    <div>
      <label htmlFor={id} className="label">
        {label} ({unit})
      </label>
      <input
        id={id}
        className="field"
        inputMode="decimal"
        value={draft ?? formatLength(valueMm, unit)}
        aria-invalid={problem !== null}
        aria-describedby={problem ? `${id}-error` : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish();
          if (event.key === "Escape") setDraft(null);
        }}
      />
      {problem && (
        <p id={`${id}-error`} className="mt-1 text-xs text-conflict">
          {problem} Not applied.
        </p>
      )}
    </div>
  );
}
