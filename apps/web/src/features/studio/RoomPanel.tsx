"use client";

import type { Dispatch } from "react";

import type { Action } from "@/lib/scene/store";
import { DEFAULT_RULES, LIMITS, type DisplayUnit, type Rules, type Scene } from "@/lib/scene/types";

import { LengthField } from "../LengthField";
import { ObstaclesEditor } from "./ObstaclesEditor";
import { OpeningsEditor } from "./OpeningsEditor";
import { RoomSizeEditor } from "./RoomSizeEditor";

export function RoomPanel({ scene, dispatch }: { scene: Scene; dispatch: Dispatch<Action> }) {
  const unit = scene.display_unit;
  return (
    <div className="space-y-6">
      <RoomSizeEditor
        // A new unit or new measurements start a fresh form.
        key={`${unit}:${JSON.stringify(scene.room.vertices)}:${scene.room.ceiling_height_mm}`}
        room={scene.room}
        unit={unit}
        onApply={(vertices, ceiling_height_mm) =>
          dispatch({ type: "setRoom", vertices, ceiling_height_mm })
        }
      />
      <p className="text-xs text-muted">
        Walls are lettered on the plan. Measure along a wall from its left or top end.
      </p>
      <OpeningsEditor room={scene.room} unit={unit}
        onChange={(openings) => dispatch({ type: "setOpenings", openings })} />
      <ObstaclesEditor room={scene.room} obstacles={scene.obstacles} unit={unit}
        onChange={(obstacles) => dispatch({ type: "setObstacles", obstacles })} />

      <label className="flex items-start gap-2 rounded-md border border-line bg-sheet p-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 accent-(--color-accent)"
          checked={scene.room.features_confirmed}
          onChange={(event) =>
            dispatch({ type: "setFeaturesConfirmed", confirmed: event.target.checked })
          }
        />
        <span>
          I’ve added every door, window and fixed obstacle in this room.
          <span className="mt-1 block text-xs text-muted">
            Until you confirm this, a layout can’t pass all checks. An empty list doesn’t show
            that nothing is there.
          </span>
        </span>
      </label>

      <RulesEditor key={unit} rules={scene.rules} unit={unit}
        onChange={(rules) => dispatch({ type: "setRules", rules })} />
    </div>
  );
}

function RulesEditor({
  rules,
  unit,
  onChange,
}: {
  rules: Rules;
  unit: DisplayUnit;
  onChange: (rules: Rules) => void;
}) {
  return (
    <section aria-labelledby="rules-title" className="space-y-2">
      <h2 id="rules-title" className="section-title">
        Your preferences
      </h2>
      <p className="text-xs text-muted">
        These are your planning choices, not building or safety rules.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-(--color-accent)"
          checked={rules.walkway_width_mm !== null}
          onChange={(event) =>
            onChange({
              ...rules,
              walkway_width_mm: event.target.checked ? DEFAULT_RULES.walkway_width_mm : null,
            })
          }
        />
        Check walking routes
      </label>
      {rules.walkway_width_mm !== null && (
        <LengthField label="Walkway width" unit={unit} range={LIMITS.walkway}
          valueMm={rules.walkway_width_mm}
          onCommit={(walkway_width_mm) => onChange({ ...rules, walkway_width_mm })} />
      )}
      <LengthField label="Warn below this spare room" unit={unit} range={LIMITS.fitMargin}
        valueMm={rules.fit_margin_mm}
        onCommit={(fit_margin_mm) => onChange({ ...rules, fit_margin_mm })} />
      <LengthField label="Window zone depth" unit={unit} range={LIMITS.windowZone}
        valueMm={rules.window_clearance_mm}
        onCommit={(window_clearance_mm) => onChange({ ...rules, window_clearance_mm })} />
    </section>
  );
}
