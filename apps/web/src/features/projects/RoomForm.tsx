"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api, messageOf } from "@/lib/api";
import { lShape, rectangle, type NotchCorner } from "@/lib/scene/room";
import type { RoomEditResult } from "@/lib/scene/roomEdit";
import { DEFAULT_RULES, LIMITS, type DisplayUnit, type Point, type Scene } from "@/lib/scene/types";
import { parseLengthInRange, withUnit, type ParsedLength } from "@/lib/scene/units";

import { usePreferences } from "../account/usePreferences";
import { RoomBuilder } from "../roombuilder/RoomBuilder";
import { RoomOutline } from "./RoomOutline";

type Shape = "rectangle" | "l" | "custom";

/** An empty room to draw in, started from the measured width and depth. */
const blankScene = (vertices: Point[], unit: DisplayUnit): Scene => ({
  schema_version: 3,
  display_unit: unit,
  room: { vertices, ceiling_height_mm: 2500, openings: [], features_confirmed: false, size_estimated: false, geometry_status: null, look: null },
  items: [],
  obstacles: [],
  rules: { ...DEFAULT_RULES },
  budget: null,
});
type Measure = "width" | "depth" | "ceiling" | "notchWidth" | "notchDepth";

const EMPTY: Record<Measure, string> = {
  width: "",
  depth: "",
  ceiling: "",
  notchWidth: "",
  notchDepth: "",
};

const LABELS: Record<Measure, string> = {
  width: "Room width",
  depth: "Room depth",
  ceiling: "Ceiling height",
  notchWidth: "Cut-out width",
  notchDepth: "Cut-out depth",
};

const CORNERS: { value: NotchCorner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

/** Typical rooms, in cm. A room started from one is marked as estimated until measured. */
export const TEMPLATES: {
  name: string;
  shape: Shape;
  corner?: NotchCorner;
  sizes: Partial<Record<Measure, string>>;
}[] = [
  { name: "Small single bedroom", shape: "rectangle", sizes: { width: "270", depth: "300", ceiling: "250" } },
  { name: "Double bedroom", shape: "rectangle", sizes: { width: "350", depth: "380", ceiling: "250" } },
  { name: "Home office", shape: "rectangle", sizes: { width: "240", depth: "280", ceiling: "250" } },
  { name: "Studio flat", shape: "rectangle", sizes: { width: "450", depth: "600", ceiling: "260" } },
  {
    name: "L-shaped living room", shape: "l", corner: "top-right",
    sizes: { width: "600", depth: "500", ceiling: "260", notchWidth: "220", notchDepth: "180" },
  },
];

/**
 * Fields start empty on purpose: a pre-filled measurement is easy to mistake for
 * a real one. Templates fill them, and the room is then saved as estimated.
 */
export function RoomForm({ estimated = false }: { estimated?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  // Starts in the unit chosen in Account preferences, until changed here.
  const { preferences } = usePreferences();
  const [chosenUnit, setUnit] = useState<DisplayUnit | null>(null);
  const unit = chosenUnit ?? preferences.default_unit;
  const [shape, setShape] = useState<Shape>("rectangle");
  const [wallPanel, setWallPanel] = useState<HTMLElement | null>(null);
  const [corner, setCorner] = useState<NotchCorner>("top-right");
  const [text, setText] = useState(EMPTY);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [template, setTemplate] = useState<string | null>(null);
  // The latest drawing, for "Custom shape".
  const [drawn, setDrawn] = useState<RoomEditResult | null>(null);

  const side = LIMITS.roomSide;
  const parsed: Record<Measure, ParsedLength> = {
    width: parseLengthInRange(text.width, unit, side),
    depth: parseLengthInRange(text.depth, unit, side),
    ceiling: parseLengthInRange(text.ceiling, unit, LIMITS.ceiling),
    notchWidth: parseLengthInRange(text.notchWidth, unit, side),
    notchDepth: parseLengthInRange(text.notchDepth, unit, side),
  };
  const needed: Measure[] =
    shape === "l"
      ? ["width", "depth", "notchWidth", "notchDepth", "ceiling"]
      : ["width", "depth", "ceiling"];

  const errors: Partial<Record<Measure, string>> = {};
  for (const key of needed) {
    const result = parsed[key];
    if (!result.ok) errors[key] = result.reason;
  }
  const mm = (key: Measure) => {
    const result = parsed[key];
    return result.ok ? result.mm : null;
  };
  const width = mm("width");
  const depth = mm("depth");
  const notchWidth = mm("notchWidth");
  const notchDepth = mm("notchDepth");
  if (shape === "l") {
    // Both arms of the L must stay at least one minimum wall wide.
    if (width !== null && notchWidth !== null && width - notchWidth < side.min) {
      errors.notchWidth = "Must be at least 30 cm narrower than the room.";
    }
    if (depth !== null && notchDepth !== null && depth - notchDepth < side.min) {
      errors.notchDepth = "Must be at least 30 cm shallower than the room.";
    }
  }

  let outline: Point[] | null = null;
  let drawProblem: string | null = null;
  if (width !== null && depth !== null) {
    if (shape === "custom") {
      drawProblem = drawn?.problems[0] ?? null;
      outline = drawn && !drawProblem ? drawn.scene.room.vertices : null;
    } else if (shape === "rectangle") outline = rectangle(width, depth);
    else if (notchWidth !== null && notchDepth !== null && !errors.notchWidth && !errors.notchDepth) {
      outline = lShape(width, depth, notchWidth, notchDepth, corner);
    }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    const ceiling = mm("ceiling");
    if (!name.trim() || Object.keys(errors).length || !outline || ceiling === null) return;
    setSaving(true);
    setFailure(null);
    try {
      const project = await api.createProject(name.trim(), {
        schema_version: 3,
        display_unit: unit,
        room: {
          vertices: outline,
          ceiling_height_mm: ceiling,
          openings: [],
          features_confirmed: false,
          // Estimates stay marked, and block "passed all checks", until measured.
          size_estimated: estimated || template !== null,
          geometry_status: estimated || template !== null ? "estimated" : "measured",
          look: null,
        },
        items: [],
        obstacles: [],
        rules: { ...DEFAULT_RULES },
        budget: null,
      });
      router.push(`/studio/${project.id}`);
    } catch (error) {
      setFailure(messageOf(error));
      setSaving(false);
    }
  };

  const field = (key: Measure) => {
    const showError = errors[key] && (attempted || text[key] !== "");
    return (
      <div key={key}>
        <label className="label" htmlFor={`room-${key}`}>
          {LABELS[key]} ({unit})
        </label>
        <input
          id={`room-${key}`}
          className="field"
          inputMode="decimal"
          autoComplete="off"
          value={text[key]}
          aria-invalid={Boolean(showError)}
          aria-describedby={showError ? `room-${key}-error` : undefined}
          onChange={(event) => {
            // Typing fixes the unit: a late-loading preference must never change what was typed.
            if (chosenUnit === null) setUnit(unit);
            setText({ ...text, [key]: event.target.value });
          }}
        />
        {showError && (
          <p id={`room-${key}-error`} className="mt-1 text-xs text-conflict">
            {errors[key]}
          </p>
        )}
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate className={`grid gap-6 ${shape === "custom" ? "" : "md:grid-cols-[1fr_15rem]"}`}>
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="room-name">
            Room name
          </label>
          <input
            id="room-name"
            className="field"
            placeholder="New apartment, bedroom"
            maxLength={LIMITS.nameLength}
            value={name}
            aria-invalid={attempted && !name.trim()}
            onChange={(event) => setName(event.target.value)}
          />
          {attempted && !name.trim() && (
            <p className="mt-1 text-xs text-conflict">Give the room a name.</p>
          )}
        </div>

        <fieldset>
          <legend className="label">Start from a typical room (optional)</legend>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((option) => (
              <button key={option.name} type="button"
                className="chip min-h-8 cursor-pointer px-3 hover:border-ink/25 hover:bg-wash aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-sheet"
                aria-pressed={template === option.name}
                onClick={() => {
                  setTemplate(option.name);
                  setUnit("cm");
                  setShape(option.shape);
                  if (option.corner) setCorner(option.corner);
                  setText({ ...EMPTY, ...option.sizes });
                }}>
                {option.name}
              </button>
            ))}
          </div>
          {template && (
            <p className="mt-2 text-xs text-caution" role="status">
              Typical sizes for a {template.toLowerCase()}. Change them to your own; the room stays
              marked as estimated until you confirm you’ve measured it.
            </p>
          )}
        </fieldset>

        <div className="flex flex-wrap gap-4">
          <fieldset>
            <legend className="label">Shape</legend>
            <div className="inline-flex rounded-xs bg-wash p-0.5">
              {(["rectangle", "l", "custom"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className="segment"
                  aria-pressed={shape === value}
                  onClick={() => setShape(value)}
                >
                  {value === "l" ? "L-shaped" : value === "custom" ? "Custom shape" : "Rectangle"}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="label">Units</legend>
            <div className="inline-flex rounded-xs bg-wash p-0.5">
              {(["cm", "m", "mm"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className="segment"
                  aria-pressed={unit === value}
                  // Typed numbers are cleared: "400" must never silently change meaning.
                  onClick={() => {
                    if (value !== unit) setText(EMPTY);
                    setUnit(value);
                  }}
                >
                  {value}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="grid grid-cols-2 gap-3">{needed.map(field)}</div>

        {shape === "l" && (
          <div>
            <label className="label" htmlFor="room-corner">
              Cut-out corner
            </label>
            <select
              id="room-corner"
              className="field"
              value={corner}
              onChange={(event) => setCorner(event.target.value as NotchCorner)}
            >
              {CORNERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {shape === "custom" && (
          width !== null && depth !== null ? (
            <div className="space-y-1.5">
              <p className="text-xs text-muted">
                Starts as your {withUnit(width, unit)} × {withUnit(depth, unit)} rectangle. Drag
                walls and corners, double-click a wall to add a corner, add a niche, or click a
                length to type it. Changing the width or depth above starts the drawing again.
              </p>
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
                <div className="h-[26rem] overflow-hidden rounded-md bg-sheet ring-1 ring-line">
                  <RoomBuilder key={`${width}x${depth}:${unit}`} scene={blankScene(rectangle(width, depth), unit)}
                    unit={unit} onDraft={setDrawn} panel={wallPanel} />
                </div>
                {/* The builder puts its wall lengths here, for the figures a tape measure gives. */}
                <div ref={setWallPanel} className="min-w-0" />
              </div>
              {attempted && drawProblem && (
                <p className="text-xs text-conflict">{drawProblem}</p>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted">Enter the room’s width and depth to start drawing from them.</p>
          )
        )}

        {failure && (
          <p role="alert" className="rounded-xs bg-conflict-wash p-3 text-sm text-conflict">
            {failure}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-lg w-full sm:w-auto" disabled={saving}>
          {saving ? "Creating…" : "Create room"}
        </button>
      </div>

      {shape !== "custom" && <RoomOutline outline={outline} unit={unit} />}
    </form>
  );
}
