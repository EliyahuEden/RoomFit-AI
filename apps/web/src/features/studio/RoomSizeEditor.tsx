"use client";

import { useState } from "react";

import { CautionIcon, RulerIcon } from "@/components/icons";
import { describeOutline, outlineOf, roomEditProblems, shapeProblem, type RoomShape } from "@/lib/scene/room";
import { LIMITS, type DisplayUnit, type Point, type Room } from "@/lib/scene/types";
import { formatLength, parseLengthInRange, withUnit } from "@/lib/scene/units";

import { DraftField } from "./fields";

type Props = {
  room: Room;
  unit: DisplayUnit;
  onApply: (vertices: Point[], ceiling: number) => void;
};

const CORNER_NAMES = {
  "top-left": "top left",
  "top-right": "top right",
  "bottom-left": "bottom left",
  "bottom-right": "bottom right",
} as const;

/**
 * Change the room's measurements while keeping its shape and cut-out corner, so
 * every door and window stays on its wall. Furniture is never moved.
 */
export function RoomSizeEditor({ room, unit, onApply }: Props) {
  const shape = describeOutline(room.vertices);
  const [editing, setEditing] = useState(false);

  if (!shape) {
    return (
      <p className="text-xs text-muted">
        This room has its own shape. Use Edit walls to change it; every wall’s length is shown
        on the plan.
      </p>
    );
  }

  const summary =
    `${withUnit(shape.width, unit)} × ${withUnit(shape.depth, unit)}` +
    (shape.shape === "l"
      ? `, ${formatLength(shape.notchWidth, unit)} × ${withUnit(shape.notchDepth, unit)} cut-out at the ${CORNER_NAMES[shape.corner]}`
      : "") +
    `, ceiling ${withUnit(room.ceiling_height_mm, unit)}`;

  return (
    <section aria-labelledby="size-title" className="space-y-2">
      <h2 id="size-title" className="section-title">
        Room size
      </h2>
      {editing ? (
        <SizeForm room={room} shape={shape} unit={unit}
          onCancel={() => setEditing(false)}
          onApply={(vertices, ceiling) => {
            onApply(vertices, ceiling);
            setEditing(false);
          }} />
      ) : (
        <>
          <p className="text-sm">{summary}</p>
          <button type="button" className="btn w-full" onClick={() => setEditing(true)}>
            <RulerIcon /> Change measurements
          </button>
        </>
      )}
    </section>
  );
}

function SizeForm({
  room,
  shape,
  unit,
  onApply,
  onCancel,
}: {
  room: Room;
  shape: RoomShape;
  unit: DisplayUnit;
  onApply: (vertices: Point[], ceiling: number) => void;
  onCancel: () => void;
}) {
  const l = shape.shape === "l";
  const [text, setText] = useState({
    width: formatLength(shape.width, unit),
    depth: formatLength(shape.depth, unit),
    notchWidth: l ? formatLength(shape.notchWidth, unit) : "",
    notchDepth: l ? formatLength(shape.notchDepth, unit) : "",
    ceiling: formatLength(room.ceiling_height_mm, unit),
  });

  const read = (value: string, range: { min: number; max: number }) =>
    parseLengthInRange(value, unit, range);
  const fields = {
    width: read(text.width, LIMITS.roomSide),
    depth: read(text.depth, LIMITS.roomSide),
    notchWidth: l ? read(text.notchWidth, LIMITS.roomSide) : null,
    notchDepth: l ? read(text.notchDepth, LIMITS.roomSide) : null,
    ceiling: read(text.ceiling, LIMITS.ceiling),
  };
  const bad = Object.entries(fields).find(([, parsed]) => parsed && !parsed.ok);
  const mm = (parsed: ReturnType<typeof read> | null) => (parsed?.ok ? parsed.mm : 0);

  let next: RoomShape | null = null;
  if (!bad) {
    next = shape.shape === "l"
      ? {
          ...shape,
          width: mm(fields.width),
          depth: mm(fields.depth),
          notchWidth: mm(fields.notchWidth),
          notchDepth: mm(fields.notchDepth),
        }
      : { ...shape, width: mm(fields.width), depth: mm(fields.depth) };
  }
  const geometry = next ? shapeProblem(next) : null;
  const vertices = next && !geometry ? outlineOf(next) : null;
  const ceiling = mm(fields.ceiling);
  const broken = vertices ? roomEditProblems(room, vertices, ceiling) : [];
  const reason = bad
    ? `${LABELS[bad[0] as keyof typeof LABELS]}: ${(bad[1] as { reason: string }).reason}`
    : geometry;

  const field = (key: keyof typeof text) => (
    <DraftField label={LABELS[key]} unit={unit} value={text[key]}
      onChange={(value) => setText({ ...text, [key]: value })} />
  );

  return (
    <form
      aria-label="Room measurements"
      className="space-y-2 rounded-lg border border-accent bg-sheet p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (vertices && !broken.length) onApply(vertices, ceiling);
      }}
    >
      <div className="grid grid-cols-2 gap-1.5">
        {field("width")}
        {field("depth")}
        {l && field("notchWidth")}
        {l && field("notchDepth")}
        {field("ceiling")}
      </div>
      {reason && (
        <p role="alert" className="text-xs text-conflict">
          {reason}
        </p>
      )}
      {broken.length > 0 && (
        <div role="alert" className="flex gap-2 rounded-lg bg-caution-wash p-2 text-xs text-caution">
          <span className="mt-px shrink-0"><CautionIcon size={14} /></span>
          <div>
            <p className="font-semibold">Move or remove these first:</p>
            <ul className="mt-1 space-y-0.5">
              {broken.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <p className="text-xs text-muted">
        Furniture stays where it is. The fit check will show anything now outside the room, and
        you’ll be asked to confirm doors, windows and obstacles again.
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!vertices || broken.length > 0}>
          Apply
        </button>
      </div>
    </form>
  );
}

const LABELS = {
  width: "Room width",
  depth: "Room depth",
  notchWidth: "Cut-out width",
  notchDepth: "Cut-out depth",
  ceiling: "Ceiling height",
};
