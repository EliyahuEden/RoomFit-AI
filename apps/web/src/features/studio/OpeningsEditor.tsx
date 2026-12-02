"use client";

import { useState } from "react";

import { endNames, openingProblem, wallInfos, type WallInfo } from "@/lib/scene/openings";
import {
  LIMITS,
  type DisplayUnit,
  type Door,
  type Opening,
  type Room,
  type Window as RoomWindow,
} from "@/lib/scene/types";
import { withUnit } from "@/lib/scene/units";

import { LengthField } from "../LengthField";
import { DraftField, readMeasurements, SelectField } from "./fields";

type Props = {
  room: Room;
  unit: DisplayUnit;
  onChange: (openings: Opening[]) => void;
};

const wallOptions = (walls: WallInfo[], unit: DisplayUnit) =>
  walls.map((wall) => ({
    value: String(wall.index),
    label: `Wall ${wall.letter} · ${wall.side} · ${withUnit(wall.lengthMm, unit)}`,
  }));

const DOOR_TYPES: { value: Door["door_type"]; label: string }[] = [
  { value: "hinged", label: "Hinged" },
  { value: "sliding", label: "Sliding" },
  { value: "open", label: "Open doorway or pocket door" },
];

export function OpeningsEditor({ room, unit, onChange }: Props) {
  const [adding, setAdding] = useState<"door" | "window" | null>(null);
  const [problem, setProblem] = useState<{ id: string; reason: string } | null>(null);
  const walls = wallInfos(room);
  const full = room.openings.length >= LIMITS.openings;

  /** Apply an edit only if the room stays valid; otherwise say why. */
  const update = (changed: Opening) => {
    const reason = openingProblem(room, changed);
    if (reason) return setProblem({ id: changed.id, reason });
    setProblem(null);
    onChange(room.openings.map((o) => (o.id === changed.id ? changed : o)));
  };

  return (
    <section aria-labelledby="openings-title" className="space-y-2">
      <h2 id="openings-title" className="section-title">
        Doors and windows
      </h2>

      <ul className="space-y-2">
        {room.openings.map((opening) => (
          <li key={opening.id}>
            <details className="rounded-xs border border-line bg-sheet">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {opening.name}
                <span className="ms-2 text-xs font-normal text-muted">
                  wall {walls[opening.wall_index]?.letter}, {withUnit(opening.width_mm, unit)}
                </span>
              </summary>
              <div className="space-y-2 border-t border-line p-3">
                <OpeningFields
                  // A new unit starts fresh fields: typed text never changes meaning.
                  key={unit}
                  opening={opening}
                  walls={walls}
                  unit={unit}
                  onChange={update}
                />
                {problem?.id === opening.id && (
                  <p role="alert" className="text-xs text-conflict">
                    {problem.reason} Not applied.
                  </p>
                )}
                <button
                  type="button"
                  className="btn w-full !text-conflict"
                  onClick={() => onChange(room.openings.filter((o) => o.id !== opening.id))}
                >
                  Remove {opening.name}
                </button>
              </div>
            </details>
          </li>
        ))}
      </ul>

      {adding ? (
        <NewOpeningForm
          key={`${adding}:${unit}`}
          kind={adding}
          room={room}
          unit={unit}
          onCancel={() => setAdding(null)}
          onAdd={(opening) => {
            onChange([...room.openings, opening]);
            setAdding(null);
          }}
        />
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="btn" disabled={full} onClick={() => setAdding("door")}>
            Add door
          </button>
          <button type="button" className="btn" disabled={full} onClick={() => setAdding("window")}>
            Add window
          </button>
        </div>
      )}
    </section>
  );
}

function OpeningFields({
  opening,
  walls,
  unit,
  onChange,
}: {
  opening: Opening;
  walls: WallInfo[];
  unit: DisplayUnit;
  onChange: (opening: Opening) => void;
}) {
  const wall = walls[opening.wall_index]!;
  return (
    <>
      <SelectField
        label="Wall"
        value={String(opening.wall_index)}
        options={wallOptions(walls, unit)}
        onChange={(value) => onChange({ ...opening, wall_index: Number(value) })}
      />
      <div className="grid grid-cols-2 gap-1.5">
        <LengthField label={`From ${endNames(wall).near} end`} unit={unit}
          range={LIMITS.wallOffset} valueMm={opening.offset_mm}
          onCommit={(offset_mm) => onChange({ ...opening, offset_mm })} />
        <LengthField label="Width" unit={unit} range={LIMITS.openingWidth}
          valueMm={opening.width_mm}
          onCommit={(width_mm) => onChange({ ...opening, width_mm })} />
        <LengthField label="Height" unit={unit} range={LIMITS.height} valueMm={opening.height_mm}
          onCommit={(height_mm) => onChange({ ...opening, height_mm })} />
        {opening.kind === "window" && (
          <LengthField label="Sill height" unit={unit} range={LIMITS.elevation}
            valueMm={opening.sill_height_mm}
            onCommit={(sill_height_mm) => onChange({ ...opening, sill_height_mm })} />
        )}
      </div>
      {opening.kind === "door" && (
        <DoorMovement door={opening} wall={wall} unit={unit} onChange={onChange} />
      )}
    </>
  );
}

function DoorMovement({
  door,
  wall,
  unit,
  onChange,
}: {
  door: Door;
  wall: WallInfo;
  unit: DisplayUnit;
  onChange: (door: Door) => void;
}) {
  const ends = endNames(wall);
  const endOptions = [
    { value: "near" as const, label: `The ${ends.near} end` },
    { value: "far" as const, label: `The ${ends.far} end` },
  ];
  return (
    <>
      <SelectField label="Door type" value={door.door_type} options={DOOR_TYPES}
        onChange={(door_type) => onChange({ ...door, door_type })} />
      {door.door_type === "hinged" && (
        <>
          <SelectField label="Hinge at" value={door.hinge} options={endOptions}
            onChange={(hinge) => onChange({ ...door, hinge })} />
          <SelectField
            label="Opens"
            value={door.swing}
            options={[
              { value: "inward", label: "Into this room" },
              { value: "outward", label: "Out of this room" },
            ]}
            onChange={(swing) => onChange({ ...door, swing })}
          />
          <AngleField value={door.open_angle_deg}
            onCommit={(open_angle_deg) => onChange({ ...door, open_angle_deg })} />
        </>
      )}
      {door.door_type === "sliding" && (
        <>
          <SelectField label="Slides toward" value={door.hinge} options={endOptions}
            onChange={(hinge) => onChange({ ...door, hinge })} />
          <LengthField label="Sticks into room by" unit={unit} range={LIMITS.trackDepth}
            valueMm={door.track_depth_mm}
            onCommit={(track_depth_mm) => onChange({ ...door, track_depth_mm })} />
        </>
      )}
    </>
  );
}

function AngleField({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    const degrees = Number(draft);
    if (draft?.trim() && Number.isInteger(degrees) && degrees >= 45 && degrees <= 180) {
      onCommit(degrees);
    }
    setDraft(null);
  };
  return (
    <label className="block">
      <span className="label">Opens up to (45 to 180 degrees)</span>
      <input className="field" inputMode="numeric" value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)} onBlur={finish}
        onKeyDown={(event) => event.key === "Enter" && finish()} />
    </label>
  );
}

const EMPTY = { offset: "", width: "", height: "", sill: "", track: "" };

/** Measurements start empty: a pre-filled door size is easy to mistake for yours. */
function NewOpeningForm({
  kind,
  room,
  unit,
  onAdd,
  onCancel,
}: {
  kind: "door" | "window";
  room: Room;
  unit: DisplayUnit;
  onAdd: (opening: Opening) => void;
  onCancel: () => void;
}) {
  const walls = wallInfos(room);
  const [wallIndex, setWallIndex] = useState(0);
  const [doorType, setDoorType] = useState<Door["door_type"]>("hinged");
  const [hinge, setHinge] = useState<Door["hinge"]>("near");
  const [swing, setSwing] = useState<Door["swing"]>("inward");
  const [text, setText] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const wall = walls[wallIndex]!;
  const ends = endNames(wall);
  const sliding = kind === "door" && doorType === "sliding";

  const field = (key: keyof typeof EMPTY, label: string) => (
    <DraftField label={label} unit={unit} value={text[key]}
      onChange={(value) => setText({ ...text, [key]: value })} />
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const read = readMeasurements(unit, {
      offset: { label: "Distance", text: text.offset, range: LIMITS.wallOffset },
      width: { label: "Width", text: text.width, range: LIMITS.openingWidth },
      height: { label: "Height", text: text.height, range: LIMITS.height },
      ...(kind === "window"
        ? { sill: { label: "Sill height", text: text.sill, range: LIMITS.elevation } }
        : {}),
      ...(sliding
        ? { track: { label: "Sticks into room by", text: text.track, range: LIMITS.trackDepth } }
        : {}),
    } as Parameters<typeof readMeasurements>[1]);
    if (!read.ok) return setError(read.reason);
    const mm = read.mm as Record<keyof typeof EMPTY, number>;

    const count = room.openings.filter((o) => o.kind === kind).length + 1;
    const shared = {
      id: crypto.randomUUID(),
      name: `${kind === "door" ? "Door" : "Window"} ${count}`,
      wall_index: wallIndex,
      offset_mm: mm.offset,
      width_mm: mm.width,
      height_mm: mm.height,
    };
    const opening: Opening =
      kind === "window"
        ? ({ ...shared, kind, sill_height_mm: mm.sill } satisfies RoomWindow)
        : ({
            ...shared,
            kind,
            door_type: doorType,
            hinge,
            swing,
            open_angle_deg: 90,
            track_depth_mm: sliding ? mm.track : 0,
          } satisfies Door);
    const reason = openingProblem(room, opening);
    if (reason) return setError(reason);
    onAdd(opening);
  };

  return (
    <form onSubmit={submit} noValidate aria-label={`New ${kind}`}
      className="space-y-2 rounded-xs border border-accent bg-sheet p-3">
      <SelectField label="Wall" value={String(wallIndex)} options={wallOptions(walls, unit)}
        onChange={(value) => setWallIndex(Number(value))} />
      <div className="grid grid-cols-2 gap-1.5">
        {field("offset", `From ${ends.near} end`)}
        {field("width", "Width")}
        {field("height", "Height")}
        {kind === "window" && field("sill", "Sill height")}
      </div>
      {kind === "door" && (
        <>
          <SelectField label="Door type" value={doorType} options={DOOR_TYPES}
            onChange={setDoorType} />
          {doorType !== "open" && (
            <SelectField
              label={doorType === "hinged" ? "Hinge at" : "Slides toward"}
              value={hinge}
              options={[
                { value: "near", label: `The ${ends.near} end` },
                { value: "far", label: `The ${ends.far} end` },
              ]}
              onChange={setHinge}
            />
          )}
          {doorType === "hinged" && (
            <SelectField
              label="Opens"
              value={swing}
              options={[
                { value: "inward", label: "Into this room" },
                { value: "outward", label: "Out of this room" },
              ]}
              onChange={setSwing}
            />
          )}
          {sliding && field("track", "Sticks into room by")}
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-conflict">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save {kind}
        </button>
      </div>
    </form>
  );
}
