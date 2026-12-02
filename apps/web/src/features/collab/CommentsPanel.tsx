"use client";

import { useEffect, useState } from "react";

import { CheckIcon, TrashIcon } from "@/components/icons";
import { api, messageOf, type RoomComment } from "@/lib/api";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** Notes on the room, shared with everyone who can open it. */
export function CommentsPanel({ projectId, isOwner }: { projectId: string; isOwner: boolean }) {
  const [comments, setComments] = useState<RoomComment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    api.comments(projectId).then(
      (found) => {
        if (active) setComments(found);
      },
      (error) => {
        if (active) setProblem(messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, refresh]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      setRefresh((n) => n + 1);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="comments-title" className="space-y-3">
      <h2 id="comments-title" className="section-title">Comments</h2>
      {comments?.length === 0 && (
        <p className="text-xs text-muted">Notes for everyone you share this room with.</p>
      )}
      {comments && comments.length > 0 && (
        <ul className="space-y-2" data-testid="comment-list">
          {comments.map((comment) => (
            <li key={comment.id} className={`rounded-sm border border-line p-2.5 text-sm ${comment.resolved ? "bg-wash text-muted" : "bg-paper"}`}>
              <p className="whitespace-pre-wrap break-words">{comment.body}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                <span>{comment.mine ? "You" : (comment.author ?? "A former member")}</span>
                <span>{when.format(new Date(comment.created_at))}</span>
                {comment.resolved && <span className="inline-flex items-center gap-0.5"><CheckIcon size={12} /> Resolved</span>}
                {(comment.mine || isOwner) && (
                  <span className="ms-auto flex gap-1">
                    <button type="button" className="underline underline-offset-2 hover:text-ink" disabled={busy}
                      onClick={() => void act(() => api.resolveComment(projectId, comment.id, !comment.resolved))}>
                      {comment.resolved ? "Reopen" : "Resolve"}
                    </button>
                    <button type="button" className="hover:text-conflict" disabled={busy}
                      onClick={() => void act(() => api.deleteComment(projectId, comment.id))}>
                      <TrashIcon size={13} label="Delete comment" />
                    </button>
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-1.5" onSubmit={(event) => {
        event.preventDefault();
        const body = draft.trim();
        if (!body) return;
        void act(async () => {
          await api.addComment(projectId, body);
          setDraft("");
        });
      }}>
        <textarea className="field min-h-16" maxLength={1000} placeholder="Add a comment" aria-label="New comment"
          value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="btn w-full" disabled={busy || !draft.trim()}>Post comment</button>
      </form>
      {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
    </section>
  );
}
