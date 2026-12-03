"use client";

import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/StatusBadge";
import { PlanThumbnail } from "@/features/projects/PlanThumbnail";
import { headline } from "@/features/studio/status";
import type { LayoutOption, LayoutResponse } from "@/lib/api";
import type { DisplayUnit } from "@/lib/scene/types";

import { DesignRules } from "./DesignRules";

import {
  ordered,
  outcomeText,
  planOf,
  SCORE_LABELS,
  scoreLines,
  usefulKeys,
  type ScoreKey,
} from "./scores";

type Props = {
  result: LayoutResponse;
  unit: DisplayUnit;
  busy: boolean;
  onPreview: (option: LayoutOption) => void;
  onMore: () => void;
  onClose: () => void;
};

/** Every option side by side, with its measurements. Choosing previews it first. */
export function LayoutComparison({ result, unit, busy, onPreview, onMore, onClose }: Props) {
  const [by, setBy] = useState<ScoreKey>("open");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [result]);
  const keys = usefulKeys(result.options);
  const options = ordered(result.options, keys.includes(by) ? by : "open");

  return (
    <section aria-labelledby="layouts-heading" className="flex h-full flex-col overflow-y-auto p-4"
      data-testid="layout-comparison">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 id="layouts-heading" ref={heading} tabIndex={-1} className="display text-2xl">
          Layout options
        </h2>
        <div>
          <p className="text-sm text-muted" data-testid="layout-outcome">
            {outcomeText(result)}
          </p>
          <p role="note" className="text-xs text-muted">
            Your room has not changed, and editing is paused. Preview one to see it on the plan and in 3D.
          </p>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {options.length > 1 && keys.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              Order by
              <select className="field w-auto" value={by}
                onChange={(event) => setBy(event.target.value as ScoreKey)}>
                {keys.map((key) => (
                  <option key={key} value={key}>{SCORE_LABELS[key]}</option>
                ))}
              </select>
            </label>
          )}
          {result.outcome === "found" && (
            <button type="button" className="btn" disabled={busy} onClick={onMore}>
              {busy ? "Working…" : "Show other options"}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Back to my room
          </button>
        </div>
      </div>

      {result.reasons.length > 0 && (
        <ul className="mb-4 space-y-1 rounded-sm bg-caution-wash p-3 text-sm text-caution"
          data-testid="layout-reasons">
          {result.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      {options.length > 0 && (
        <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {options.map((option) => {
            const status = headline(option.report, "current");
            return (
              <li key={option.label} className="surface flex flex-col overflow-hidden"
                data-testid="layout-option" data-label={option.label}>
                <div className="aspect-[4/3] bg-paper p-4">
                  <PlanThumbnail plan={planOf(option.scene)} label={`Plan of option ${option.label}`} />
                </div>
                <div className="flex flex-1 flex-col gap-3 border-t border-line p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold">Option {option.label}</h3>
                    <StatusBadge tone={status.tone}>{status.text}</StatusBadge>
                  </div>
                  <div data-testid="layout-profile">
                    <p className="text-sm font-medium">{option.profile_label}</p>
                    <p className="text-xs text-muted">{option.profile_summary}</p>
                  </div>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
                    {scoreLines(option.scores, unit).map((line) => (
                      <div key={line.key} className="contents">
                        <dt className="text-muted">{line.label}</dt>
                        <dd className="text-end tabular-nums">{line.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <DesignRules design={option.design} />
                  <p className="text-xs text-muted">
                    Moves {option.operations.length}{" "}
                    {option.operations.length === 1 ? "piece" : "pieces"}.
                  </p>
                  <button type="button" className="btn btn-primary mt-auto"
                    onClick={() => onPreview(option)}>
                    Preview option {option.label}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-4 text-xs text-muted">
        Measurements come from the plan: clear floor is measured on a 10 cm grid. Every option was
        checked by the same fit engine as your room. Each option is the best found for its
        aim; design preferences are scored with that aim’s weights. Positions are tried in steps, so a layout
        that isn’t shown may still exist.
      </p>
    </section>
  );
}
