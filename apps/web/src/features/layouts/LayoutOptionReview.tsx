"use client";

import { useEffect, useRef } from "react";

import { StatusBadge } from "@/components/StatusBadge";
import { headline } from "@/features/studio/status";
import type { LayoutOption } from "@/lib/api";
import type { DisplayUnit } from "@/lib/scene/types";

import { DesignRules } from "./DesignRules";
import { scoreLines } from "./scores";

type Props = {
  option: LayoutOption;
  unit: DisplayUnit;
  busy: boolean;
  failure: string | null;
  /** Why it can't be chosen right now, if it can't. */
  blocked: string | null;
  onChoose: () => void;
  onBack: () => void;
};

export function LayoutOptionReview({ option, unit, busy, failure, blocked, onChoose, onBack }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [option]);
  const status = headline(option.report, "current");

  return (
    <section aria-labelledby="option-title" className="space-y-4" data-testid="layout-option-review">
      <div>
        <h2 id="option-title" ref={heading} tabIndex={-1} className="text-lg font-semibold">
          Option {option.label}
        </h2>
        <p className="text-sm font-medium">{option.profile_label}</p>
        <p className="mt-0.5 text-xs text-muted">
          Layout option · preview only. Dashed outlines show where things are now.
        </p>
      </div>
      <StatusBadge tone={status.tone}>{status.text}</StatusBadge>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
        {scoreLines(option.scores, unit).map((line) => (
          <div key={line.key} className="contents">
            <dt className="text-muted">{line.label}</dt>
            <dd className="text-end tabular-nums">{line.value}</dd>
          </div>
        ))}
      </dl>
      <DesignRules design={option.design} open />
      {failure && (
        <p role="alert" className="rounded-sm bg-conflict-wash p-3 text-sm text-conflict">
          {failure}
        </p>
      )}
      <div className="space-y-2 border-t border-line pt-3">
        {blocked && <p className="text-xs text-caution">{blocked}</p>}
        <p className="text-xs text-muted">
          Choosing it makes a suggested change you can review in full and then apply.
        </p>
        <button type="button" className="btn btn-primary w-full" disabled={busy || blocked !== null}
          onClick={onChoose}>
          Review and apply option {option.label}
        </button>
        <button type="button" className="btn w-full" disabled={busy} onClick={onBack}>
          Back to options
        </button>
      </div>
    </section>
  );
}
