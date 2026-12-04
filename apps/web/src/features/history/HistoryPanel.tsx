"use client";

import { useEffect, useState } from "react";

import { api, messageOf, type RevisionSummary } from "@/lib/api";

const timeFormat = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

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
        // A timeline, newest at the top: the day on the left, a rail of dots, what happened on the right.
        // (Its structure follows the "Changelog Timeline" block from 21st.dev, in RoomFit's own tokens.)
        <ol className="pt-1" data-testid="history">
          {rows.map((row) => {
            const current = row.revision === revision;
            const at = new Date(row.created_at);
            return (
              <li key={row.revision} className="group flex items-stretch" data-testid="history-row">
                <div className="w-14 shrink-0 pe-3 pt-0.5 text-end">
                  <p className="text-xs font-semibold tabular-nums">v{row.revision}</p>
                  <p className="text-[11px] text-muted tabular-nums">{dayFormat.format(at)}</p>
                </div>
                <div className="relative min-w-0 flex-1 border-s border-line pb-5 ps-5 group-last:border-transparent group-last:pb-1">
                  <span aria-hidden
                    className={`absolute top-1.5 -start-px size-2.5 -translate-x-1/2 rounded-full border-2 rtl:translate-x-1/2 ${
                      current ? "border-accent bg-accent" : "border-ink/35 bg-sheet"
                    }`} />
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <span className="sr-only">Version {row.revision}: </span>
                        {ORIGIN_LABELS[row.origin] ?? "Saved"}
                        {current && (
                          <span className="ms-2 rounded-full bg-accent-wash px-2 py-0.5 text-xs text-accent">
                            Current
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        {timeFormat.format(at)}, {row.item_count} {row.item_count === 1 ? "item" : "items"}
                      </p>
                    </div>
                    {!current && (
                      <button type="button" className="btn min-h-8 px-2.5 text-xs" disabled={busy}
                        aria-label={`View version ${row.revision}`} onClick={() => onView(row.revision)}>
                        View
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
