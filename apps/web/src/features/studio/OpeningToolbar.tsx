"use client";

import { LengthField } from "@/features/LengthField";
import { wallInfos } from "@/lib/scene/openings";
import { LIMITS, type DisplayUnit, type Opening, type Room } from "@/lib/scene/types";

type Props = {
  opening: Opening;
  room: Room;
  unit: DisplayUnit;
  /** Placed from the palette with a typical size that nobody has changed yet. */
  typical: boolean;
  onChange: (opening: Opening) => void;
  onRemove: () => void;
  onClose: () => void;
};

/** Quick controls for the door or window selected on the plan. */
export function OpeningToolbar({ opening, room, unit, typical, onChange, onRemove, onClose }: Props) {
  const wall = wallInfos(room)[opening.wall_index];
  const door = opening.kind === "door" ? opening : null;
  return (
    <div role="toolbar" aria-label={`${opening.name} on the plan`} data-testid="opening-toolbar"
      className="absolute bottom-14 left-1/2 z-10 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 space-y-2 rounded-xl border border-line bg-sheet p-3 shadow-float">
      <div className="flex flex-wrap items-center gap-2">
        <p className="me-auto text-sm font-semibold">
          {opening.name}
          <span className="ms-2 font-normal text-muted">wall {wall?.letter}</span>
        </p>
        {door && door.door_type !== "open" && (
          <button type="button" className="btn" onClick={() => onChange({ ...door, hinge: door.hinge === "near" ? "far" : "near" })}>
            {door.door_type === "sliding" ? "Slide the other way" : "Flip hinge side"}
          </button>
        )}
        {door && door.door_type === "hinged" && (
          <button type="button" className="btn" onClick={() => onChange({ ...door, swing: door.swing === "inward" ? "outward" : "inward" })}>
            Opens {door.swing === "inward" ? "into the room" : "outwards"}
          </button>
        )}
        <button type="button" className="btn btn-quiet text-conflict" onClick={onRemove}>Remove</button>
        <button type="button" className="btn btn-quiet" onClick={onClose}>Done</button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <LengthField label="Width" unit={unit} range={LIMITS.openingWidth} valueMm={opening.width_mm}
          onCommit={(width_mm) => onChange({ ...opening, width_mm })} />
        <LengthField label="Height" unit={unit} range={LIMITS.height} valueMm={opening.height_mm}
          onCommit={(height_mm) => onChange({ ...opening, height_mm })} />
        {opening.kind === "window" ? (
          <LengthField label="Sill" unit={unit} range={LIMITS.elevation} valueMm={opening.sill_height_mm}
            onCommit={(sill_height_mm) => onChange({ ...opening, sill_height_mm })} />
        ) : (
          <LengthField label="From wall end" unit={unit} range={LIMITS.wallOffset} valueMm={opening.offset_mm}
            onCommit={(offset_mm) => onChange({ ...opening, offset_mm })} />
        )}
      </div>
      <p className="text-xs text-muted">
        {typical
          ? "Typical size, not yours yet. Drag its ends or type your measured width."
          : "Drag it along the wall, or onto another wall. Drag the round ends to change the width."}
      </p>
    </div>
  );
}
