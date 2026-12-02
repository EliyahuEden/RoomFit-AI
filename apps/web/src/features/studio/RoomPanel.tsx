"use client";

import type { Dispatch } from "react";

import { CautionIcon } from "@/components/icons";
import { PhotosPanel } from "@/features/photos/PhotosPanel";
import type { Action } from "@/lib/scene/store";
import { DEFAULT_RULES, LIMITS, type DisplayUnit, type Rules, type Scene } from "@/lib/scene/types";

import { LengthField } from "../LengthField";
import { ObstaclesEditor } from "./ObstaclesEditor";
import { OpeningsEditor } from "./OpeningsEditor";
import { RoomSizeEditor } from "./RoomSizeEditor";

export function RoomPanel({
  projectId,
  scene,
  dispatch,
  onEditWalls,
}: {
  projectId: string;
  scene: Scene;
  dispatch: Dispatch<Action>;
  /** Opens the room builder on the plan. */
  onEditWalls: () => void;
}) {
  const unit = scene.display_unit;
  return (
    <div className="space-y-6">
      {scene.room.size_estimated && (
        <div className="space-y-2 rounded-lg bg-caution-wash p-3 text-sm" data-testid="size-estimated">
          <p className="flex gap-2 font-semibold text-caution">
            <span className="mt-0.5 shrink-0"><CautionIcon size={14} /></span>
            These measurements are estimates
          </p>
          <p className="text-xs text-ink">
            Fit checks still run, but the room can’t pass all checks until you measure every wall
            and the ceiling and enter them below.
          </p>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5 accent-(--color-accent)"
              onChange={(event) => {
                if (event.target.checked) dispatch({ type: "setSizeEstimated", estimated: false });
              }} />
            I’ve measured every wall and the ceiling, and the sizes below are right.
          </label>
        </div>
      )}
      <div className="space-y-1.5">
        <button type="button" className="btn w-full justify-center" onClick={onEditWalls}>
          Edit walls
        </button>
        <p className="text-xs text-muted">
          Drag walls and corners, add a niche or an angled wall, or type exact lengths.
        </p>
      </div>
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
        Walls are lettered on the plan. Measure along a wall from its left end (or top end, for an upright wall).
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

      <PhotosPanel projectId={projectId} />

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
