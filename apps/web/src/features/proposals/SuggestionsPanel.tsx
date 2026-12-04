"use client";

import { useEffect, useState } from "react";

import { api, messageOf, type ProposalSummary } from "@/lib/api";

type Props = {
  projectId: string;
  /** The revision the editor is on; the list is refetched when it changes. */
  revision: number;
  /** Bumped after a decision, to refetch. */
  version: number;
  busy: boolean;
  /** Why undo can't run right now, if it can't. */
  undoBlocked: string | null;
  onReview: (proposal: ProposalSummary) => void;
  onUndo: (proposal: ProposalSummary) => void;
};

const STATE_LABELS: Record<string, string> = {
  pending: "Waiting for you",
  applied: "Applied",
  rejected: "Rejected",
  undone: "Undone",
};

export function SuggestionsPanel(props: Props) {
  const { projectId, revision, version, busy, undoBlocked, onReview, onUndo } = props;
  const [proposals, setProposals] = useState<ProposalSummary[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    api.proposals(projectId).then(
      (found) => {
        if (!active) return;
        setProposals(found);
        setFailure(null);
      },
      (error) => active && setFailure(messageOf(error)),
    );
    return () => {
      active = false;
    };
  }, [projectId, revision, version, refresh]);

  // Suggestions can arrive from outside this tab.
  useEffect(() => {
    const onFocus = () => setRefresh((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  return (
    <section aria-labelledby="suggestions-title" className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h2 id="suggestions-title" className="section-title">
          Suggested changes
        </h2>
        <button type="button" className="cursor-pointer text-xs underline"
          onClick={() => setRefresh((n) => n + 1)}>
          Refresh
        </button>
      </div>
      {failure && <p className="text-xs text-conflict">{failure}</p>}
      {!failure && proposals.length === 0 && (
        // An empty list says where suggestions come from, not just that there are none.
        <div className="rounded-sm bg-wash px-3 py-2.5 text-xs text-muted">
          <p className="font-medium text-ink">No suggestions yet</p>
          <p className="mt-0.5">
            Show layout options above to see your own furniture arranged to pass every check.
            Nothing here changes your room until you approve it.
          </p>
        </div>
      )}
      <ul className="space-y-1.5">
        {proposals.map((proposal) => {
          // "Stale" is judged against the revision on screen, which may be newer
          // than when this list was fetched.
          const stale = proposal.state === "pending" && proposal.base_revision !== revision;
          const undoable =
            proposal.state === "applied" && proposal.applied_revision === revision;
          return (
            <li key={proposal.id} data-testid="suggestion"
              className="rounded-xs border border-line bg-sheet p-2.5 text-sm">
              <p className="font-medium">{proposal.title}</p>
              {proposal.source === "assistant" && (
                <p className="text-xs text-muted">Suggested by the assistant</p>
              )}
              <p className="text-xs text-muted">
                {stale ? "Out of date: the room changed since" : STATE_LABELS[proposal.state]}
              </p>
              {proposal.state === "pending" && !stale && (
                <button type="button" className="btn mt-2" disabled={busy}
                  onClick={() => onReview(proposal)}>
                  Review
                </button>
              )}
              {undoable && (
                <>
                  <button type="button" className="btn mt-2"
                    disabled={busy || undoBlocked !== null} onClick={() => onUndo(proposal)}>
                    Undo this change
                  </button>
                  {undoBlocked && <p className="mt-1 text-xs text-muted">{undoBlocked}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
