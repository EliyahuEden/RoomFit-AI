"use client";

import { useState } from "react";

import { backAgainstWall, pushToWall, type WallSide } from "@/lib/scene/align";
import { wallInfos } from "@/lib/scene/openings";
import { LIMITS, type DisplayUnit, type Item, type Room } from "@/lib/scene/types";
import type { ItemPatch } from "@/lib/scene/store";

import { CautionIcon, CheckIcon, ChevronRightIcon, CopyIcon, LockIcon, TrashIcon } from "@/components/icons";

import { useCatalog } from "../catalog/useCatalog";
import { LengthField } from "../LengthField";
import { AccessEditor } from "./AccessEditor";

type Props = {
  item: Item;
  room: Room;
  unit: DisplayUnit;
  full: boolean;
  onChange: (patch: ItemPatch) => void;
  onDuplicate: () => void;
  onRemove: () => void;
};

const POSITION_RANGE = { min: -100_000, max: 200_000 };

const WALLS: { side: WallSide; label: string }[] = [
  { side: "left", label: "Left" },
  { side: "top", label: "Top" },
  { side: "bottom", label: "Bottom" },
  { side: "right", label: "Right" },
];

export function Inspector({ item, room, unit, full, onChange, onDuplicate, onRemove }: Props) {
  const angled = wallInfos(room).filter((w) => Math.abs(w.along[0]) > 1e-9 && Math.abs(w.along[1]) > 1e-9);

  return (
    <section aria-labelledby="inspector-title" className="space-y-5">
      <h2 id="inspector-title" className="sr-only">
        Selected item
      </h2>
      <div className="space-y-2">
        <TextField label="Name" value={item.name} onCommit={(name) => onChange({ name })} />
        {item.dimension_source === "unconfirmed" ? (
          <div className="flex items-center gap-2 rounded-sm bg-caution-wash px-3 py-2 text-xs text-caution">
            <span aria-hidden className="shrink-0"><CautionIcon size={14} /></span>
            <p className="grow">These sizes are unconfirmed. Check all three against a tape measure.</p>
            <button type="button" className="btn btn-paper shrink-0 py-1 text-xs !text-ink"
              onClick={() => onChange({ dimension_source: "user_confirmed" })}>
              I measured these sizes
            </button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className="text-valid"><CheckIcon size={14} /></span> Sizes confirmed by you.
          </p>
        )}
      </div>

      <Group title="Size">
        <div className="grid grid-cols-3 gap-1.5">
          <LengthField label="Width" unit={unit} range={LIMITS.footprint} valueMm={item.width_mm}
            onCommit={(width_mm) => onChange({ width_mm })} />
          <LengthField label="Depth" unit={unit} range={LIMITS.footprint} valueMm={item.depth_mm}
            onCommit={(depth_mm) => onChange({ depth_mm })} />
          <LengthField label="Height" unit={unit}
            range={item.kind === "rug" ? LIMITS.rugHeight : LIMITS.height} valueMm={item.height_mm}
            onCommit={(height_mm) => onChange({ height_mm })} />
        </div>
      </Group>

      <LookPicker item={item} onChange={onChange} />

      <Group title="Place">
        <div className="grid grid-cols-[1fr_1fr_0.8fr] gap-1.5">
          <LengthField label="Centre from left" unit={unit} range={POSITION_RANGE} stepMm={0.5}
            valueMm={item.x_mm} onCommit={(x_mm) => onChange({ x_mm })} />
          <LengthField label="Centre from top" unit={unit} range={POSITION_RANGE} stepMm={0.5}
            valueMm={item.y_mm} onCommit={(y_mm) => onChange({ y_mm })} />
          <TextField
            label="Rotation (degrees)"
            value={String(item.rotation_deg)}
            onCommit={(text) => {
              const degrees = Number(text);
              if (Number.isInteger(degrees)) {
                onChange({ rotation_deg: ((degrees % 360) + 360) % 360 });
              }
            }}
          />
        </div>
        <div role="group" aria-label="Push against a wall" className="space-y-1">
          <p className="label">Push against a wall</p>
          <div className="grid grid-cols-4 gap-1">
            {WALLS.map(({ side, label }) => {
              const spot = pushToWall(item, room, side);
              return (
                <button key={side} type="button" className="btn min-h-8 px-1 text-xs" disabled={!spot}
                  aria-label={`Push against the ${label.toLowerCase()} wall`}
                  onClick={() => spot && onChange(spot)}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <label className="flex items-start gap-2.5 rounded-sm bg-wash px-3 py-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 accent-(--color-accent)" checked={item.locked}
            onChange={(event) => onChange({ locked: event.target.checked })} />
          <span>
            <span className="inline-flex items-center gap-1 font-medium"><LockIcon size={14} /> Lock in place</span>
            <span className="block text-xs text-muted">
              No accidental drags, and suggestions leave it alone. You can still change it here. Shortcut: L.
            </span>
          </span>
        </label>
      </Group>

      {item.kind !== "rug" && (
        <AccessEditor access={item.access} unit={unit}
          onChange={(access) => onChange({ access })} />
      )}

      {(item.kind !== "rug" || angled.length > 0) && (
      <details className="group/more rounded-sm border border-line">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon size={14} className="transition-transform duration-150 group-open/more:rotate-90" />
          Advanced
          <span className="ms-auto text-xs font-normal text-muted">{angled.length > 0 ? "Angled walls, height above floor" : "Height above floor"}</span>
        </summary>
        <div className="space-y-4 border-t border-line p-3">
          {angled.length > 0 && (
            <div role="group" aria-label="Back against an angled wall" className="space-y-1">
              <p className="label">Back against an angled wall</p>
              <div className="flex flex-wrap gap-1">
                {angled.map((wall) => {
                  const spot = backAgainstWall(item, room, wall.index);
                  return (
                    <button key={wall.index} type="button" className="btn min-h-8 px-2 text-xs" disabled={!spot}
                      title={spot ? "Turns it to face the room and stands it against this angled wall" : "This wall is narrower than the piece"}
                      onClick={() => spot && onChange(spot)}>
                      Back to wall {wall.letter}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {item.kind !== "rug" && (
            <LengthField label="Height above floor" unit={unit} range={LIMITS.elevation}
              valueMm={item.elevation_mm}
              onCommit={(elevation_mm) => onChange({ elevation_mm })} />
          )}
        </div>
      </details>
      )}

      <div className="flex gap-1.5">
        <button type="button" className="btn grow" onClick={onDuplicate} disabled={full}>
          <CopyIcon /> Duplicate
        </button>
        <button type="button" className="btn grow !text-conflict" onClick={onRemove}>
          <TrashIcon /> Remove
        </button>
      </div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="section-title mb-2">{title}</legend>
      {children}
    </fieldset>
  );
}

function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const finish = () => {
    // An empty or unchanged entry reverts to the stored value.
    if (draft?.trim()) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input
        className="field"
        maxLength={LIMITS.nameLength}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish();
          if (event.key === "Escape") setDraft(null);
        }}
      />
    </label>
  );
}

/** Which model draws the item, and its finish. Looks only: no fit result changes. */
function LookPicker({ item, onChange }: { item: Item; onChange: (patch: ItemPatch) => void }) {
  const { catalog } = useCatalog();
  if (!catalog) return null;
  const families = catalog.families.filter((f) => f.kind === item.kind);
  const current = item.appearance
    ? catalog.families.find((f) => f.id === item.appearance!.family_id)
    : undefined;
  if (families.length === 0 && !item.appearance) return null;
  const finishes = new Map(catalog.finishes.map((f) => [f.id, f]));

  return (
    <fieldset className="space-y-2">
      <legend className="section-title mb-2">Look</legend>
      <select
        className="field"
        aria-label="Model"
        value={item.appearance?.family_id ?? ""}
        onChange={(event) => {
          const family = families.find((f) => f.id === event.target.value);
          onChange({
            appearance: family
              ? { family_id: family.id, finish_id: family.finishes[0]!, color: null, accent_color: null, model: null }
              : null,
          });
        }}
      >
        <option value="">Plain shape</option>
        {item.appearance && !current && (
          <option value={item.appearance.family_id}>No longer in the catalog</option>
        )}
        {families.map((family) => (
          <option key={family.id} value={family.id}>
            {family.name}
          </option>
        ))}
      </select>
      {current && item.appearance && (
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Finish">
          {item.appearance.color && (
            <button type="button" role="radio" aria-checked={true} aria-label="Colour from your photo"
              title="Colour from your photo"
              className="size-6 cursor-default rounded-full border border-line ring-2 ring-ink ring-offset-2 ring-offset-sheet"
              style={{ background: item.appearance.color }} />
          )}
          {item.appearance.accent_color && (
            <span role="img" aria-label="Second colour from your photo, for legs and frame"
              title="Second colour: legs and frame"
              className="size-4 rounded-full border border-line"
              style={{ background: item.appearance.accent_color }} />
          )}
          {current.finishes.map((id) => {
            const finish = finishes.get(id);
            // Choosing a catalog finish replaces a photo colour.
            const chosen = !item.appearance!.color && item.appearance!.finish_id === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-label={finish?.name ?? id}
                title={finish?.name ?? id}
                onClick={() =>
                  onChange({
                    appearance: {
                      family_id: current.id, finish_id: id, color: null, accent_color: null,
                      // A model from the library keeps its own look; the finish sets the material.
                      model: item.appearance?.model ?? null,
                    },
                  })
                }
                className="size-6 cursor-pointer rounded-full border border-line ring-offset-2 ring-offset-sheet aria-checked:ring-2 aria-checked:ring-ink"
                style={{ background: finish?.color ?? "#d8cfc2" }}
              />
            );
          })}
          <span className="ms-1 text-xs text-muted">
            {item.appearance.color
              ? `Photo colour, ${finishes.get(item.appearance.finish_id)?.name.toLowerCase() ?? ""} material`
              : (finishes.get(item.appearance.finish_id)?.name ?? "")}
          </span>
        </div>
      )}
      {item.appearance?.model && (
        <p className="text-xs" data-testid="model-look-note">
          In 3D it uses {item.appearance.model.kind === "built" ? "the model you built" : "your 3D model"} from
          the library, stretched to these sizes. Choosing another model here replaces it.
        </p>
      )}
      <p className="text-xs text-muted">Changes how it looks, never what fits.</p>
    </fieldset>
  );
}
