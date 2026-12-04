"use client";

import { useEffect, useState } from "react";

import { api, messageOf, type RevisionSummary } from "@/lib/api";

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export const ORIGIN_LABELS: Record<string, string> = {
  created: "Room created",
  edit: "Saved by you",
  suggestion: "Applied a suggestion",
  undo: "Undid a suggestion",
  restore: "Restored an earlier version",
  unknown: "Saved",
};

type Props = {
  projectId: string;
  revision: number;
  busy: boolean;
  onView: (revision: number) => void;
};

/** Every saved version, newest first. Viewing one changes nothing. */
export function HistoryPanel({ projectId, revision, busy, onView }: Props) {
  const [rows, setRows] = useState<RevisionSummary[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.revisions(projectId).then(
      (found) => {
        if (!active) return;
        setRows(found);
        setFailure(null);
      },
      (error) => active && setFailure(messageOf(error)),
    );
    return () => {
      active = false;
    };
  }, [projectId, revision, attempt]);

  return (
    <section aria-labelledby="history-title" className="space-y-3">
      <h2 id="history-title" className="section-title">
        Saved versions
      </h2>
      <p className="text-xs text-muted">
        Restoring copies an earlier version forward as a new one. Nothing is deleted.
      </p>
      {failure && (
        <div role="alert" className="text-xs text-conflict">
          {failure}
          <button type="button" className="btn mt-2" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {rows === null && !failure && <p className="text-xs text-muted">Loading…</p>}
      {rows && (
        <ol className="divide-y divide-line border-y border-line" data-testid="history">
          {rows.map((row) => {
            const current = row.revision === revision;
            return (
              <li key={row.revision} className="flex items-center gap-3 py-2.5"
                data-testid="history-row">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    Version {row.revision}
                    {current && (
                      <span className="ms-2 rounded-full bg-accent-wash px-2 py-0.5 text-xs text-accent">
                        Current
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted">
                    {ORIGIN_LABELS[row.origin] ?? "Saved"} on {timeFormat.format(new Date(row.created_at))}
                    {", "}
                    {row.item_count} {row.item_count === 1 ? "item" : "items"}
                  </p>
                </div>
                {!current && (
                  <button type="button" className="btn" disabled={busy}
                    onClick={() => onView(row.revision)}>
                    View
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
