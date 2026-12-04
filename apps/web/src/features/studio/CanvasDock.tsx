"use client";

import type { ReactNode } from "react";

import { ClearanceIcon, CubeIcon, MagnetIcon, PlanIcon, SplitIcon } from "@/components/icons";
import type { DisplayUnit } from "@/lib/scene/types";

export type ViewMode = "plan" | "split" | "3d";

export const VIEW_MODES = [
  { value: "plan", label: "Plan", Icon: PlanIcon },
  { value: "split", label: "Split", Icon: SplitIcon },
  { value: "3d", label: "3D", Icon: CubeIcon },
] as const;

/**
 * The floating dock under the canvas: how the room is shown, and the aids that
 * change how it is edited. Snap and the clearance map are real checkboxes.
 */
export function CanvasDock({ view, onView, snap, onSnap, clearance, onClearance, unit, onUnit, unitLocked }: {
  view: ViewMode;
  onView: (view: ViewMode) => void;
  snap: boolean;
  onSnap: (on: boolean) => void;
  clearance: boolean;
  onClearance: (on: boolean) => void;
  unit: DisplayUnit;
  onUnit: (unit: DisplayUnit) => void;
  /** The unit is saved with the room, so it can't change mid-preview. */
  unitLocked: boolean;
}) {
  return (
    <div className="veil pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-lg p-1 [scrollbar-width:none] lg:overflow-visible">
      <div className="inline-flex shrink-0 rounded-sm bg-ink/6 p-0.5" role="group" aria-label="View">
        {VIEW_MODES.map(({ value, label, Icon }) => (
          // On phones the word alone, so the views are named without growing the dock.
          <button key={value} type="button" className="segment segment-dark min-h-9 px-3 max-sm:px-2"
            aria-pressed={view === value} onClick={() => onView(value)}>
            <Icon size={16} className="max-sm:hidden" /> <span>{label}</span>
          </button>
        ))}
      </div>
      <Sep />
      <Toggle label="Snap" tip="Snap to walls and pieces (hold Alt to skip)" checked={snap} onChange={onSnap}>
        <MagnetIcon size={17} />
      </Toggle>
      <Toggle label="Clearance map" tip="Clearance map: free width between pieces" checked={clearance}
        onChange={onClearance}>
        <ClearanceIcon size={17} />
      </Toggle>
      <Sep />
      <div className="inline-flex shrink-0 rounded-sm bg-ink/6 p-0.5" role="group" aria-label="Units">
        {(["cm", "m", "mm"] as const).map((value) => (
          <button key={value} type="button" className="segment min-h-9 px-2.5 max-sm:px-2" aria-pressed={unit === value}
            disabled={unitLocked} onClick={() => onUnit(value)}>
            {value}
          </button>
        ))}
      </div>
    </div>
  );
}

function Sep() {
  return <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-ink/12 max-sm:hidden" />;
}

/**
 * A checkbox drawn as a tool: the real checkbox covers the whole tool, unseen,
 * so a click or tap anywhere on it lands on the checkbox itself.
 */
function Toggle({ label, tip, checked, onChange, children }: {
  label: string;
  tip: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label data-tip={tip} data-tip-side="top"
      className="tool size-10 max-sm:size-9 has-checked:bg-ink has-checked:text-sheet has-checked:hover:bg-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
      <input type="checkbox" className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0" checked={checked} aria-label={label}
        onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}
