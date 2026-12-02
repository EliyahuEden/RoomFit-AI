"use client";

import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/StatusBadge";
import { headline } from "@/features/studio/status";
import type { DesignScore, ProposalDetail } from "@/lib/api";
import type { DisplayUnit, Issue, Report } from "@/lib/scene/types";

import { describeChange } from "./describe";

type Props = {
  proposal: ProposalDetail;
  unit: DisplayUnit;
  busy: boolean;
  failure: string | null;
  /** Why Apply can't run right now, if it can't. */
  applyBlocked: string | null;
  onApply: (acceptConflicts: boolean, acceptDisruptive: boolean) => void;
  onReject: () => void;
  onClose: () => void;
  /** The plan and 3D show the room as it is now, instead of after. */
  showingBefore: boolean;
  onShowBefore: (before: boolean) => void;
  /** Continue the conversation about this suggestion. Assistant suggestions only. */
  onRefine?: () => void;
};

export function ProposalReview(props: Props) {
  const { proposal, unit, busy, failure, applyBlocked, onApply, onReject, onClose } = props;
  const { showingBefore, onShowBefore, onRefine } = props;
  const [accepted, setAccepted] = useState(false);
  const [rearrange, setRearrange] = useState(false);
  const moved = proposal.changes.filter((c) => c.kind === "moved").length;
  const needsRearrange = proposal.disruptive;
  const conflicts = proposal.candidate_report.issues.filter((i) => i.severity === "error").length;
  const needsAcceptance = conflicts > 0;
  // The side panel may be scrolled down to where the suggestion was. Focusing the
  // heading scrolls it into view and puts keyboard users at the start.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <section aria-labelledby="review-title" className="space-y-4" data-testid="proposal-review">
      <div>
        <h2 id="review-title" ref={heading} tabIndex={-1} className="text-lg font-semibold">
          {proposal.title}
        </h2>
        <p className="mt-0.5 text-xs text-muted">Suggested change · preview only</p>
        {proposal.source === "assistant" && (
          <p className="text-xs text-muted">
            Suggested by the assistant. What changes and what fits are calculated by RoomFit;
            reasons are the assistant’s own words.
          </p>
        )}
      </div>

      <div role="group" aria-label="Show the room" data-testid="before-after"
        className="grid grid-cols-2 rounded-xs bg-wash p-0.5">
        <button type="button" className="segment" aria-pressed={showingBefore}
          onClick={() => onShowBefore(true)}>
          Before
        </button>
        <button type="button" className="segment" aria-pressed={!showingBefore}
          onClick={() => onShowBefore(false)}>
          After
        </button>
      </div>

      {needsRearrange && (
        <p className="rounded-sm bg-caution-wash p-3 text-sm text-caution" data-testid="disruptive">
          This rearranges your room: {moved} pieces you placed would move. Check the plan
          before applying.
        </p>
      )}

      <div>
        <h3 className="label">What would change</h3>
        <ul className="space-y-1.5 text-sm">
          {proposal.changes.map((change) => (
            <li key={`${change.item_id}-${change.kind}`}
              className="rounded-sm border border-line bg-sheet p-2">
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

      <IssueList title="Fixes" tone="bg-valid-wash text-valid" issues={proposal.resolved}
        testId="resolved" />
      <IssueList title="New problems" tone="bg-conflict-wash text-conflict" issues={proposal.introduced}
        testId="introduced" />

      <Unresolved report={proposal.candidate_report} />

      <DesignChanges before={proposal.design_before} after={proposal.design_after} />

      {failure && (
        <p role="alert" className="rounded-xs bg-conflict-wash p-3 text-sm text-conflict">
          {failure}
        </p>
      )}

      <div className="space-y-2 border-t border-line pt-3">
        {needsRearrange && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 accent-(--color-accent)" checked={rearrange}
              data-testid="accept-disruptive"
              onChange={(event) => setRearrange(event.target.checked)} />
            <span>I want my room rearranged ({moved} pieces move)</span>
          </label>
        )}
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
          disabled={
            busy ||
            applyBlocked !== null ||
            (needsAcceptance && !accepted) ||
            (needsRearrange && !rearrange)
          }
          onClick={() => onApply(needsAcceptance && accepted, needsRearrange && rearrange)}>
          Apply to my room
        </button>
        {onRefine && (
          <button type="button" className="btn w-full" disabled={busy} onClick={onRefine}>
            Refine with the assistant
          </button>
        )}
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

/**
 * How the design preferences (docs/08) score before and after. Preferences, not
 * fit: only the fit check decides what fits. Only rules whose score changed.
 */
function DesignChanges({ before, after }: { before: DesignScore; after: DesignScore }) {
  const old = new Map(before.rules.map((r) => [r.rule, r.score]));
  const changed = after.rules.filter((r) => Math.abs((old.get(r.rule) ?? r.score) - r.score) > 0.01);
  const total = (score: number) => Math.round(score * 100);
  return (
    <div data-testid="design-changes">
      <h3 className="label">Design preferences</h3>
      <p className="text-xs text-muted">
        Overall {total(before.total)} → {total(after.total)} out of 100. These are layout
        preferences, not fit problems.
      </p>
      {changed.length > 0 && (
        <ul className="mt-1.5 space-y-1 text-sm">
          {changed.map((rule) => {
            const was = old.get(rule.rule) ?? rule.score;
            const better = rule.score > was;
            return (
              <li key={rule.rule} className="rounded-sm border border-line p-2">
                <span className="flex justify-between gap-2">
                  <span>{rule.label}</span>
                  <span className={better ? "text-valid" : "text-caution"}>
                    {total(was)} → {total(rule.score)}
                  </span>
                </span>
                <span className="block text-xs text-muted">{rule.detail}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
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
            className={`rounded-sm p-2 ${
              issue.severity === "error" ? "bg-conflict-wash text-conflict" : "bg-caution-wash text-caution"
            }`}>
            {issue.message}
          </li>
        ))}
        {report.checks_not_performed.map(({ check, reason }) => (
          <li key={check} className="rounded-sm bg-wash p-2 text-muted">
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
    <StatusBadge tone={summary.tone}>{summary.text}</StatusBadge>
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
          <li key={index} className={`rounded-sm p-2 ${tone}`}>
            {issue.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
