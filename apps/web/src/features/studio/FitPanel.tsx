"use client";

import { CautionIcon, CheckIcon, ConflictIcon, PendingIcon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";
import type { Issue, Report } from "@/lib/scene/types";

import { CHECK_LABELS, headline } from "./status";
import type { Freshness } from "./useLiveValidation";

type Props = {
  report: Report;
  freshness: Freshness;
  onRetry: () => void;
  onSelect: (issue: Issue) => void;
};

function kindOf(issue: Issue) {
  if (issue.severity === "error") return "Conflict";
  if (issue.code === "tight_fit") return "Tight fit";
  if (issue.code === "opening_obstructed") return "Worth knowing";
  return "To confirm";
}

export function FitPanel({ report, freshness, onRetry, onSelect }: Props) {
  const summary = headline(report, freshness);
  const current = freshness === "current";

  return (
    <section aria-labelledby="fit-title" className="space-y-3">
      {/* The drawer already shows "Fit check" as its title; this names the section for screen readers. */}
      <h2 id="fit-title" className="sr-only">
        Fit check
      </h2>
      <StatusBadge tone={summary.tone} size="md">
        {summary.text}
      </StatusBadge>

      {freshness === "unavailable" && (
        <div className="text-xs text-muted">
          <p>Your latest changes have not been checked.</p>
          <button type="button" className="btn mt-2" onClick={onRetry}>
            Check again
          </button>
        </div>
      )}

      {current && report.issues.length > 0 && (
        <ul className="space-y-1.5" data-testid="issue-list">
          {report.issues.map((issue, index) => {
            const error = issue.severity === "error";
            const Icon = error ? ConflictIcon : CautionIcon;
            return (
              <li key={`${issue.code}-${index}`}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer gap-2.5 rounded-sm border border-line bg-sheet p-2.5 text-start text-sm transition-colors duration-150 hover:border-muted hover:bg-wash"
                  onClick={() => onSelect(issue)}
                >
                  <span className={`mt-0.5 shrink-0 ${error ? "text-conflict" : "text-caution"}`}>
                    <Icon />
                  </span>
                  <span>
                    <span className={`block text-xs font-semibold ${error ? "text-conflict" : "text-caution"}`}>
                      {kindOf(issue)}
                    </span>
                    {issue.message}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <details open className="text-xs">
        <summary className="cursor-pointer font-semibold">What this check covers</summary>
        <ul className="mt-2 space-y-1">
          {report.checks_performed.map((check) => (
            <li key={check} className="flex items-center gap-1.5">
              <span className="text-valid"><CheckIcon size={14} /></span>
              {CHECK_LABELS[check]}
            </li>
          ))}
        </ul>
        {report.checks_not_performed.length > 0 && (
          <>
            <p className="mt-3 font-semibold text-caution">Not checked yet</p>
            <ul className="mt-1 space-y-1.5 text-muted" data-testid="skipped-checks">
              {report.checks_not_performed.map(({ check, reason }) => (
                <li key={check} className="flex gap-1.5">
                  <span className="mt-px shrink-0"><PendingIcon size={14} /></span>
                  <span>
                    {CHECK_LABELS[check]}
                    <span className="block">{reason}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-3 text-muted">
          {report.access_requirement_count === 0
            ? "No item has access space set, so none was checked."
            : `Access space settings checked: ${report.access_requirement_count}.`}{" "}
          Chairs are treated as movable: they can collide, but don’t block access or walking.
        </p>
        <p className="mt-3 text-muted">
          A fit check doesn’t cover delivery, assembly, outlets, wall condition or building rules.
        </p>
      </details>
    </section>
  );
}
