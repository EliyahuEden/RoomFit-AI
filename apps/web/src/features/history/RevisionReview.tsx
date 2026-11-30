"use client";

import { useEffect, useRef } from "react";

import { HistoryIcon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";
import { headline } from "@/features/studio/status";
import type { RevisionDetail } from "@/lib/api";

type Props = {
  detail: RevisionDetail;
  busy: boolean;
  failure: string | null;
  /** Why restoring can't happen right now, if it can't. */
  blocked: string | null;
  onRestore: () => void;
  onClose: () => void;
};

export function RevisionReview({ detail, busy, failure, blocked, onRestore, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const summary = headline(detail.report, "current");

  return (
    <section aria-labelledby="revision-title" className="space-y-4" data-testid="revision-review">
      <div>
        <h2 id="revision-title" ref={heading} tabIndex={-1}
          className="inline-flex items-center gap-2 text-lg font-semibold">
          <HistoryIcon size={18} /> Version {detail.revision}
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          An earlier version · view only. Dashed outlines show where things are now.
        </p>
      </div>
      <StatusBadge tone={summary.tone}>{summary.text}</StatusBadge>
      {failure && (
        <p role="alert" className="rounded-lg bg-conflict-wash p-3 text-sm text-conflict">
          {failure}
        </p>
      )}
      <div className="space-y-2 border-t border-line pt-3">
        {blocked && <p className="text-xs text-caution">{blocked}</p>}
        <button type="button" className="btn btn-primary w-full" disabled={busy || blocked !== null}
          onClick={onRestore}>
          Restore as a new version
        </button>
        <button type="button" className="btn w-full" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
