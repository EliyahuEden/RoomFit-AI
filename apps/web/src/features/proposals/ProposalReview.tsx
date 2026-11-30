"use client";

import { useEffect, useRef, useState } from "react";

import { headline, TONE_CLASSES } from "@/features/studio/status";
import type { ProposalDetail } from "@/lib/api";
import type { DisplayUnit, Issue, Report } from "@/lib/scene/types";

import { describeChange } from "./describe";

type Props = {
  proposal: ProposalDetail;
  unit: DisplayUnit;
  busy: boolean;
  failure: string | null;
  /** Why Apply can't run right now, if it can't. */
  applyBlocked: string | null;
  onApply: (acceptConflicts: boolean) => void;
  onReject: () => void;
  onClose: () => void;
};

export function ProposalReview(props: Props) {
  const { proposal, unit, busy, failure, applyBlocked, onApply, onReject, onClose } = props;
  const [accepted, setAccepted] = useState(false);
  const conflicts = proposal.candidate_report.issues.filter((i) => i.severity === "error").length;
  const needsAcceptance = conflicts > 0;
  // The side panel may be scrolled down to where the suggestion was. Focusing the
  // heading scrolls it into view and puts keyboard users at the start.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <section aria-labelledby="review-title" className="space-y-4" data-testid="proposal-review">
      <div>
        <h2 id="review-title" ref={heading} tabIndex={-1} className="eyebrow">
          Reviewing a suggestion
        </h2>
        <p className="font-display mt-1 text-lg font-semibold">{proposal.title}</p>
        {proposal.source === "assistant" && (
          <p className="text-xs text-muted">
            Suggested by the assistant. What changes and what fits are calculated by RoomFit;
            reasons are the assistant’s own words.
          </p>
        )}
      </div>

      <div>
        <h3 className="label">What would change</h3>
        <ul className="space-y-1.5 text-sm">
          {proposal.changes.map((change) => (
            <li key={`${change.item_id}-${change.kind}`}
              className={`rounded-md border-s-4 bg-sheet p-2 ${
                change.kind === "removed" ? "border-conflict" : "border-accent"
              }`}>
              {describeChange(change, unit)}
              {proposal.notes[change.item_id] && (
                <span className="mt-1 block text-xs text-muted" data-testid="assistant-reason">
                  Assistant’s reason (not verified): {proposal.notes[change.item_id]}
                </span>
              )}
              {change.loses_confirmation && (
                <span className="mt-1 block text-xs text-caution">
                  Its sizes would no longer count as confirmed by you.
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
        <dt className="text-muted">Now</dt>
        <dd><Verdict report={proposal.base_report} /></dd>
        <dt className="text-muted">After</dt>
        <dd data-testid="verdict-after"><Verdict report={proposal.candidate_report} /></dd>
      </dl>

      <IssueList title="Fixes" tone="border-accent" issues={proposal.resolved}
        testId="resolved" />
      <IssueList title="New problems" tone="border-conflict" issues={proposal.introduced}
        testId="introduced" />

      <Unresolved report={proposal.candidate_report} />

      {failure && (
        <p role="alert" className="rounded-md bg-conflict-wash p-3 text-sm text-conflict">
          {failure}
        </p>
      )}

      <div className="space-y-2 border-t border-line pt-3">
        {needsAcceptance && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 accent-(--color-accent)" checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)} />
            <span>
              Apply even though {conflicts} {conflicts === 1 ? "conflict remains" : "conflicts remain"}
            </span>
          </label>
        )}
        {applyBlocked && <p className="text-xs text-caution">{applyBlocked}</p>}
        <button type="button" className="btn btn-primary w-full"
          disabled={busy || applyBlocked !== null || (needsAcceptance && !accepted)}
          onClick={() => onApply(needsAcceptance && accepted)}>
          Apply to my room
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="btn !text-conflict" disabled={busy} onClick={onReject}>
            Reject
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Close preview
          </button>
        </div>
      </div>
    </section>
  );
}

/** Everything still standing between this result and passing all checks. */
function Unresolved({ report }: { report: Report }) {
  const open = report.issues.filter((issue) => issue.code !== "opening_obstructed");
  if (!open.length && !report.checks_not_performed.length) return null;
  return (
    <div data-testid="unresolved">
      <h3 className="label">Still not satisfied after this change</h3>
      <ul className="space-y-1 text-sm">
        {open.map((issue, index) => (
          <li key={index}
            className={`rounded-md border-s-4 bg-sheet p-2 ${
              issue.severity === "error" ? "border-conflict" : "border-caution"
            }`}>
            {issue.message}
          </li>
        ))}
        {report.checks_not_performed.map(({ check, reason }) => (
          <li key={check} className="rounded-md border-s-4 border-line bg-sheet p-2 text-muted">
            Not checked: {reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Verdict({ report }: { report: Report }) {
  const summary = headline(report, "current");
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 font-semibold ${TONE_CLASSES[summary.tone]}`}>
      {summary.text}
    </span>
  );
}

function IssueList({
  title,
  tone,
  issues,
  testId,
}: {
  title: string;
  tone: string;
  issues: Issue[];
  testId: string;
}) {
  if (!issues.length) return null;
  return (
    <div data-testid={testId}>
      <h3 className="label">
        {title} ({issues.length})
      </h3>
      <ul className="space-y-1 text-sm">
        {issues.map((issue, index) => (
          <li key={index} className={`rounded-md border-s-4 bg-sheet p-2 ${tone}`}>
            {issue.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
