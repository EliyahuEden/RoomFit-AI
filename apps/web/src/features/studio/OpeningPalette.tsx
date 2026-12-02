"use client";

import type { OpeningTemplate } from "@/lib/scene/manipulate";

/** The drag data type, so the plan only reacts to doors and windows from here. */
export const OPENING_DRAG_TYPE = "application/x-roomfit-opening";

/**
 * Which template is being dragged. Browsers hide drag data until the drop, but
 * the plan needs it while hovering to preview where it would land.
 */
export const draggedTemplate: { current: OpeningTemplate | null } = { current: null };

const TEMPLATES: { value: OpeningTemplate; label: string; hint: string }[] = [
  { value: "door", label: "Door", hint: "Hinged, 80 cm" },
  { value: "sliding-door", label: "Sliding door", hint: "80 cm" },
  { value: "passage", label: "Opening", hint: "No door, 90 cm" },
  { value: "window", label: "Window", hint: "120 cm" },
];

function Symbol({ value }: { value: OpeningTemplate }) {
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10" aria-hidden="true">
      <line x1={2} y1={24} x2={38} y2={24} className="stroke-ink" strokeWidth={3} />
      {value === "window" && (
        <>
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-accent" strokeWidth={5} />
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-sheet" strokeWidth={1.5} />
        </>
      )}
      {value === "door" && (
        <>
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-sheet" strokeWidth={4} />
          <line x1={9} y1={24} x2={9} y2={4} className="stroke-ink" strokeWidth={2} />
          <path d="M 9 4 A 20 20 0 0 1 29 24" className="fill-none stroke-ink" strokeWidth={1} strokeDasharray="3 2" />
        </>
      )}
      {value === "sliding-door" && (
        <>
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-sheet" strokeWidth={4} />
          <line x1={9} y1={20} x2={31} y2={20} className="stroke-ink" strokeWidth={2.5} />
          <line x1={3} y1={16} x2={25} y2={16} className="stroke-ink" strokeWidth={1} strokeDasharray="3 2" />
        </>
      )}
      {value === "passage" && (
        <>
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-sheet" strokeWidth={4} />
          <line x1={9} y1={24} x2={31} y2={24} className="stroke-ink" strokeWidth={1.25} strokeDasharray="2 3" />
        </>
      )}
    </svg>
  );
}

/**
 * Doors and windows to drag onto a wall of the plan. Clicking one instead waits
 * for a click on a wall, which also works with touch and the keyboard.
 */
export function OpeningPalette({
  placing,
  disabled,
  onPlace,
}: {
  placing: OpeningTemplate | null;
  disabled?: boolean;
  onPlace: (template: OpeningTemplate | null) => void;
}) {
  return (
    <section aria-labelledby="opening-palette-title" className="space-y-2">
      <h2 id="opening-palette-title" className="section-title">Doors &amp; windows</h2>
      <p className="text-xs text-muted">Drag one onto a wall, or click it and then click a wall.</p>
      <div className="grid grid-cols-2 gap-1.5">
        {TEMPLATES.map(({ value, label, hint }) => (
          <button
            key={value}
            type="button"
            draggable={!disabled}
            disabled={disabled}
            data-testid={`palette-${value}`}
            aria-pressed={placing === value}
            className="flex flex-col items-start gap-1 rounded-lg border border-line bg-paper p-2 text-start transition-colors hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-wash disabled:opacity-50"
            onClick={() => onPlace(placing === value ? null : value)}
            onDragStart={(event) => {
              draggedTemplate.current = value;
              event.dataTransfer.setData(OPENING_DRAG_TYPE, value);
              event.dataTransfer.effectAllowed = "copy";
            }}
            onDragEnd={() => {
              draggedTemplate.current = null;
            }}
          >
            <Symbol value={value} />
            <span className="text-sm font-medium leading-tight">{label}</span>
            <span className="text-xs text-muted">{hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
