"use client";

import { useState } from "react";

import { LIMITS, type DisplayUnit, type Item, type ItemKind } from "@/lib/scene/types";
import { parseLengthInRange } from "@/lib/scene/units";

import { CatalogBrowser } from "../catalog/CatalogBrowser";
import { LibraryPanel } from "../library/LibraryPanel";

export type NewItem = Pick<
  Item,
  "name" | "kind" | "width_mm" | "depth_mm" | "height_mm" | "dimension_source" | "access" | "appearance"
>;

const KINDS: { value: ItemKind; label: string }[] = [
  { value: "bed", label: "Bed" },
  { value: "wardrobe", label: "Wardrobe" },
  { value: "desk", label: "Desk" },
  { value: "chair", label: "Chair" },
  { value: "sofa", label: "Sofa" },
  { value: "table", label: "Table" },
  { value: "storage", label: "Storage" },
  { value: "rug", label: "Rug" },
  { value: "other", label: "Other" },
];

type Props = { unit: DisplayUnit; full: boolean; onAdd: (item: NewItem) => void };

export function Library({ unit, full, onAdd }: Props) {
  const [source, setSource] = useState<"catalog" | "own">("catalog");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 border-b border-line" role="group" aria-label="Add from">
        {(["catalog", "own"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={source === value}
            onClick={() => setSource(value)}
            className="-mb-px min-h-8 cursor-pointer border-b-2 border-transparent text-xs font-semibold text-muted transition-colors duration-150 hover:text-ink aria-pressed:border-ink aria-pressed:text-ink"
          >
            {value === "catalog" ? "Catalog" : "My furniture"}
          </button>
        ))}
      </div>
      {/* Both stay mounted, so a half-filled form or a search survives switching. */}
      <div hidden={source !== "catalog"}>
        <CatalogBrowser unit={unit} full={full} onAdd={onAdd} />
      </div>
      <div hidden={source !== "own"} className="space-y-6">
        <LibraryPanel unit={unit} full={full} onAdd={onAdd} />
        <CustomItemForm unit={unit} full={full} onAdd={onAdd} />
      </div>
      {full && <p className="text-xs text-muted">A room holds up to {LIMITS.items} items.</p>}
    </div>
  );
}

const EMPTY = { name: "", width: "", depth: "", height: "" };
const FIELD_LABELS = { width: "Width", depth: "Depth", height: "Height" };

function CustomItemForm({ unit, full, onAdd }: Props) {
  const [kind, setKind] = useState<ItemKind>("other");
  const [text, setText] = useState(EMPTY);
  const [measured, setMeasured] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [textUnit, setTextUnit] = useState(unit);

  // Typed numbers never carry across a unit change, where they would mean something else.
  if (textUnit !== unit) {
    setTextUnit(unit);
    setText((current) => ({ ...EMPTY, name: current.name }));
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const width = parseLengthInRange(text.width, unit, LIMITS.footprint);
    const depth = parseLengthInRange(text.depth, unit, LIMITS.footprint);
    const heightRange = kind === "rug" ? LIMITS.rugHeight : LIMITS.height;
    const height = parseLengthInRange(text.height, unit, heightRange);
    if (!text.name.trim()) return setError("Name the item.");
    if (!width.ok) return setError(`Width: ${width.reason}`);
    if (!depth.ok) return setError(`Depth: ${depth.reason}`);
    if (!height.ok) return setError(`Height: ${height.reason}`);
    onAdd({
      name: text.name.trim(),
      kind,
      width_mm: width.mm,
      depth_mm: depth.mm,
      height_mm: height.mm,
      dimension_source: measured ? "user_confirmed" : "unconfirmed",
      access: [],
      appearance: null,
    });
    setText(EMPTY);
    setMeasured(false);
    setError(null);
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="custom-title" className="space-y-2">
      <h2 id="custom-title" className="section-title">
        Just for this room
      </h2>
      <input
        className="field"
        aria-label="Item name"
        placeholder="Name, e.g. Oak desk"
        maxLength={LIMITS.nameLength}
        value={text.name}
        onChange={(event) => setText({ ...text, name: event.target.value })}
      />
      <select
        className="field"
        aria-label="Item type"
        value={kind}
        onChange={(event) => setKind(event.target.value as ItemKind)}
      >
        {KINDS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-3 gap-1.5">
        {(["width", "depth", "height"] as const).map((key) => (
          <label key={key} className="block">
            <span className="label">
              {FIELD_LABELS[key]} ({unit})
            </span>
            <input
              className="field"
              inputMode="decimal"
              autoComplete="off"
              value={text[key]}
              onChange={(event) => setText({ ...text, [key]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-(--color-accent)"
          checked={measured}
          onChange={(event) => setMeasured(event.target.checked)}
        />
        I measured these sizes myself
      </label>
      {error && (
        <p role="alert" className="text-xs text-conflict">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={full}>
        Add to room
      </button>
    </form>
  );
}
