"use client";

import { useState } from "react";

import { itemBounds, roomBounds } from "@/lib/scene/footprint";
import { LIMITS, type DisplayUnit, type Obstacle, type ObstacleKind, type Room } from "@/lib/scene/types";
import { withUnit } from "@/lib/scene/units";

import { LengthField } from "../LengthField";
import { DraftField, readMeasurements, SelectField } from "./fields";

type Props = {
  room: Room;
  obstacles: Obstacle[];
  unit: DisplayUnit;
  onChange: (obstacles: Obstacle[]) => void;
};

const KINDS: { value: ObstacleKind; label: string }[] = [
  { value: "radiator", label: "Radiator" },
  { value: "column", label: "Column" },
  { value: "built_in", label: "Built-in unit" },
  { value: "other", label: "Other fixed thing" },
];

const POSITION = { min: -100_000, max: 200_000 };

export function ObstaclesEditor({ room, obstacles, unit, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const origin = roomBounds(room);
  const update = (changed: Obstacle) =>
    onChange(obstacles.map((o) => (o.id === changed.id ? changed : o)));

  return (
    <section aria-labelledby="obstacles-title" className="space-y-2">
      <h2 id="obstacles-title" className="section-title">
        Fixed obstacles
      </h2>
      <ul className="space-y-2">
        {obstacles.map((obstacle) => {
          const box = itemBounds(obstacle);
          return (
            <li key={obstacle.id}>
              <details className="rounded-xs border border-line bg-sheet">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  {obstacle.name}
                  <span className="ms-2 text-xs font-normal text-muted">
                    {withUnit(obstacle.width_mm, unit)} wide
                  </span>
                </summary>
                <div className="space-y-2 border-t border-line p-3" key={unit}>
                  <div className="grid grid-cols-2 gap-1.5">
                    <LengthField label="Width" unit={unit} range={LIMITS.footprint}
                      valueMm={obstacle.width_mm}
                      onCommit={(width_mm) => update({ ...obstacle, width_mm })} />
                    <LengthField label="Depth" unit={unit} range={LIMITS.footprint}
                      valueMm={obstacle.depth_mm}
                      onCommit={(depth_mm) => update({ ...obstacle, depth_mm })} />
                    <LengthField label="Height" unit={unit} range={LIMITS.height}
                      valueMm={obstacle.height_mm}
                      onCommit={(height_mm) => update({ ...obstacle, height_mm })} />
                    <LengthField label="Above floor" unit={unit} range={LIMITS.elevation}
                      valueMm={obstacle.elevation_mm}
                      onCommit={(elevation_mm) => update({ ...obstacle, elevation_mm })} />
                    <LengthField label="Left edge from left" unit={unit} range={POSITION}
                      stepMm={0.5} valueMm={box.minX - origin.minX}
                      onCommit={(left) =>
                        update({ ...obstacle, x_mm: obstacle.x_mm + left - (box.minX - origin.minX) })
                      } />
                    <LengthField label="Top edge from top" unit={unit} range={POSITION}
                      stepMm={0.5} valueMm={box.minY - origin.minY}
                      onCommit={(top) =>
                        update({ ...obstacle, y_mm: obstacle.y_mm + top - (box.minY - origin.minY) })
                      } />
                  </div>
                  <button type="button" className="btn w-full !text-conflict"
                    onClick={() => onChange(obstacles.filter((o) => o.id !== obstacle.id))}>
                    Remove {obstacle.name}
                  </button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      {adding ? (
        <NewObstacleForm key={unit} room={room} unit={unit} count={obstacles.length}
          onCancel={() => setAdding(false)}
          onAdd={(obstacle) => {
            onChange([...obstacles, obstacle]);
            setAdding(false);
          }} />
      ) : (
        <button type="button" className="btn w-full" disabled={obstacles.length >= LIMITS.obstacles}
          onClick={() => setAdding(true)}>
          Add obstacle
        </button>
      )}
    </section>
  );
}

const EMPTY = { width: "", depth: "", height: "", above: "0", left: "", top: "" };

function NewObstacleForm({
  room,
  unit,
  count,
  onAdd,
  onCancel,
}: {
  room: Room;
  unit: DisplayUnit;
  count: number;
  onAdd: (obstacle: Obstacle) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<ObstacleKind>("radiator");
  const [text, setText] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof EMPTY, label: string) => (
    <DraftField label={label} unit={unit} value={text[key]}
      onChange={(value) => setText({ ...text, [key]: value })} />
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const read = readMeasurements(unit, {
      width: { label: "Width", text: text.width, range: LIMITS.footprint },
      depth: { label: "Depth", text: text.depth, range: LIMITS.footprint },
      height: { label: "Height", text: text.height, range: LIMITS.height },
      above: { label: "Above floor", text: text.above, range: LIMITS.elevation },
      left: { label: "Left edge from left", text: text.left, range: POSITION },
      top: { label: "Top edge from top", text: text.top, range: POSITION },
    });
    if (!read.ok) return setError(read.reason);
    const { mm } = read;
    const origin = roomBounds(room);
    const label = KINDS.find((k) => k.value === kind)!.label;
    onAdd({
      id: crypto.randomUUID(),
      name: `${label} ${count + 1}`,
      kind,
      width_mm: mm.width,
      depth_mm: mm.depth,
      height_mm: mm.height,
      elevation_mm: mm.above,
      // People measure to edges; the model stores centres.
      x_mm: origin.minX + mm.left + mm.width / 2,
      y_mm: origin.minY + mm.top + mm.depth / 2,
      rotation_deg: 0,
    });
  };

  return (
    <form onSubmit={submit} noValidate aria-label="New obstacle"
      className="space-y-2 rounded-xs border border-accent bg-sheet p-3">
      <SelectField label="Type" value={kind} options={KINDS} onChange={setKind} />
      <div className="grid grid-cols-2 gap-1.5">
        {field("width", "Width")}
        {field("depth", "Depth")}
        {field("height", "Height")}
        {field("above", "Above floor")}
        {field("left", "Left edge from left")}
        {field("top", "Top edge from top")}
      </div>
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
          Save obstacle
        </button>
      </div>
    </form>
  );
}
