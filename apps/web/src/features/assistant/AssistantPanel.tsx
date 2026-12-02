"use client";

import { useEffect, useRef, useState } from "react";

import { api, messageOf, type AssistantInfo, type AssistantRun } from "@/lib/api";

const POLL_MS = 700;
const WORKING = new Set(["queued", "running"]);

const STEP_LABELS: Record<string, string> = {
  get_room_scene: "Read the room",
  check_fit: "Checked the fit",
  move_furniture: "Tried a new position",
  rotate_furniture: "Tried a rotation",
  add_furniture: "Added furniture to the draft",
  start_over: "Started the draft again",
  submit_proposal: "Prepared a suggestion",
};

type Props = {
  projectId: string;
  revision: number;
  /** Why a request can't be sent right now, if it can't. */
  blocked: string | null;
  /** A run finished with a suggestion waiting for review. */
  onSuggestion: () => void;
  onReview: (proposalId: string) => void;
  /** Text to start the next request with, e.g. from "Refine" on a suggestion. */
  draft?: { text: string; nonce: number } | null;
};

/** A run that cost a fraction of a tenth of a cent says so, rather than "$0.000". */
export function formatRunCost(microusd: number): string {
  if (microusd <= 0) return "$0";
  if (microusd < 1_000) return "under $0.001";
  return `$${(microusd / 1_000_000).toFixed(3)}`;
}

/**
 * Renders nothing unless the server says an assistant is configured. The app
 * never shows an AI control that has nothing behind it.
 */
export function AssistantPanel(props: Props) {
  const { projectId, revision, blocked, onSuggestion, onReview, draft } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  const [info, setInfo] = useState<AssistantInfo | null>(null);
  const [text, setText] = useState("");
  const [run, setRun] = useState<AssistantRun | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const working = sending || (run !== null && WORKING.has(run.status));
  const runStatus = run?.status;

  // A new draft replaces the box's text once (adjusting state while rendering,
  // so the box never shows the old text first).
  const [seenDraft, setSeenDraft] = useState<number | null>(null);
  if (draft && draft.nonce !== seenDraft) {
    setSeenDraft(draft.nonce);
    setText(draft.text);
  }
  useEffect(() => {
    if (draft) box.current?.focus();
  }, [draft]);

  useEffect(() => {
    let active = true;
    api.assistant().then(
      (found) => active && setInfo(found),
      () => active && setInfo(null),
    );
    return () => {
      active = false;
    };
  }, [runStatus]);

  const runId = run?.id;
  const polling = run !== null && WORKING.has(run.status);
  useEffect(() => {
    if (!polling || !runId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api.assistantRun(projectId, runId);
        if (!active) return;
        setRun(next);
        setFailure(null);
        if (next.status === "proposed") onSuggestion();
        if (WORKING.has(next.status)) timer = setTimeout(poll, POLL_MS);
      } catch (error) {
        if (!active) return;
        // The run continues on the server, so keep asking.
        setFailure(messageOf(error));
        timer = setTimeout(poll, POLL_MS * 3);
      }
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // `onSuggestion` is deliberately not a dependency: polling must not restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polling, runId, projectId]);

  if (!info?.enabled) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim() || blocked || working) return;
    setSending(true);
    setFailure(null);
    setRun(null);
    try {
      setRun(await api.startAssistantRun(projectId, revision, text.trim()));
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setSending(false);
    }
  };

  const cancel = async () => {
    if (!run) return;
    try {
      setRun(await api.cancelAssistantRun(projectId, run.id));
    } catch (error) {
      setFailure(messageOf(error));
    }
  };

  const reason = blocked ?? (info.runs_left_today === 0 ? "No requests left today." : null);

  return (
    <section aria-labelledby="assistant-title" className="space-y-2" data-testid="assistant">
      <h2 id="assistant-title" className="section-title">
        Ask the assistant <span className="font-normal text-muted">· experimental</span>
      </h2>
      <p className="text-xs text-muted">
        Your request, room measurements and furniture names are sent to an AI model. It can only
        suggest: nothing changes until you approve it. Check every suggestion.
      </p>
      <form onSubmit={submit} className="space-y-2">
        <label className="block">
          <span className="label">What would you like to change?</span>
          <textarea
            ref={box}
            className="field min-h-20 py-2"
            maxLength={info.max_request_chars}
            value={text}
            placeholder="Make room for a 140 × 70 cm desk"
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        {reason && <p className="text-xs text-caution">{reason}</p>}
        <button type="submit" className="btn btn-primary w-full"
          disabled={!text.trim() || reason !== null || working}>
          {working ? "Working…" : "Ask"}
        </button>
      </form>

      {failure && (
        <p role="alert" className="text-xs text-conflict">
          {failure}
        </p>
      )}

      {run && (
        <div className="rounded-xs border border-line bg-sheet p-2.5 text-sm" aria-live="polite">
          {WORKING.has(run.status) && (
            <>
              <p className="font-medium">Working on it…</p>
              <button type="button" className="btn mt-2" onClick={() => void cancel()}>
                Cancel
              </button>
            </>
          )}
          {run.status === "proposed" && run.proposal_id && (
            <>
              <p className="font-medium">A suggestion is ready. Nothing has changed yet.</p>
              <button type="button" className="btn btn-primary mt-2"
                onClick={() => onReview(run.proposal_id!)}>
                Review it
              </button>
            </>
          )}
          {run.status === "no_proposal" && (
            <>
              <p className="text-xs font-medium text-muted">The assistant’s reply · not a fit check</p>
              <p className="mt-1 whitespace-pre-wrap">{run.reply || "No suggestion was made."}</p>
            </>
          )}
          {run.status === "failed" && <p className="text-conflict">{run.message}</p>}
          {run.status === "cancelled" && <p>Cancelled. Nothing changed.</p>}
          {run.steps.length > 0 && (
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer">Steps ({run.steps.length})</summary>
              <ol className="mt-1 list-decimal ps-5">
                {run.steps.map((step, index) => (
                  <li key={index}>
                    {STEP_LABELS[step.tool] ?? "Tried an unavailable action"}
                    {!step.ok && " (refused)"}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!WORKING.has(run.status) && (
            <p className="mt-2 text-xs text-muted">
              {run.model_calls} model {run.model_calls === 1 ? "call" : "calls"} · estimated cost{" "}
              {formatRunCost(run.cost_microusd)}
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-muted">Requests left today: {info.runs_left_today}</p>
    </section>
  );
}
