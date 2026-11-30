"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { AssistantPanel } from "@/features/assistant/AssistantPanel";
import { ghostsOf } from "@/features/proposals/describe";
import { ProposalReview } from "@/features/proposals/ProposalReview";
import { SuggestionsPanel } from "@/features/proposals/SuggestionsPanel";
import {
  api,
  ApiError,
  isSignedOut,
  messageOf,
  signInUrl,
  type ProposalDetail,
  type ProposalSummary,
} from "@/lib/api";
import { findSpot } from "@/lib/scene/placement";
import { initialState, isDirty, reducer } from "@/lib/scene/store";
import { LIMITS, type Issue, type Item, type ProjectDetail } from "@/lib/scene/types";

import { FitPanel } from "./FitPanel";
import { Inspector } from "./Inspector";
import { Library, type NewItem } from "./Library";
import { PlanView } from "./PlanView";
import { RoomPanel } from "./RoomPanel";
import { headline, TONE_CLASSES, TONE_MARKS } from "./status";
import { useLiveValidation } from "./useLiveValidation";

// three.js is large and needs a browser, so it loads only when a 3D view is shown.
const RoomView3D = dynamic(() => import("./RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading 3D view…</p>,
});

type ViewMode = "plan" | "split" | "3d";

const WIDE_QUERY = "(min-width: 1280px)";

function useIsWide() {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(WIDE_QUERY);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

const newId = () => crypto.randomUUID();

export function Studio({ project, onReload }: { project: ProjectDetail; onReload: () => void }) {
  const [state, dispatch] = useReducer(reducer, project, (p) =>
    initialState(p.scene, p.revision),
  );
  const editorScene = state.present;
  const dirty = isDirty(state);
  const live = useLiveValidation(editorScene, project.report);

  // A preview lives beside the editor and never touches it: the user's own scene,
  // history and unsaved changes are exactly as they left them when it closes.
  const [preview, setPreview] = useState<ProposalDetail | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  const previewing = preview !== null;

  const scene = useMemo(
    () =>
      preview
        ? { ...preview.candidate_scene, display_unit: editorScene.display_unit }
        : editorScene,
    [preview, editorScene],
  );
  const report = preview ? preview.candidate_report : live.report;
  const freshness = preview ? "current" : live.freshness;
  const retry = live.retry;
  const ghosts = useMemo(() => (preview ? ghostsOf(preview.changes) : undefined), [preview]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chosenView, setView] = useState<ViewMode | null>(null);
  const wide = useIsWide();
  const view = chosenView ?? (wide ? "split" : "plan");
  const [snap, setSnap] = useState(true);
  const [tab, setTab] = useState<"furniture" | "room">("furniture");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{
    message: string;
    stale: boolean;
    signedOut: boolean;
  } | null>(null);

  const selected = scene.items.find((item) => item.id === selectedId) ?? null;
  const full = scene.items.length >= LIMITS.items;

  const errors = useMemo(
    () => report.issues.filter((issue) => issue.severity === "error"),
    [report],
  );
  // While a check is pending the previous tint stays, to avoid flicker during edits;
  // precise problem areas are hidden because they may no longer be where they were.
  const conflictIds = useMemo(
    () =>
      new Set(
        errors.flatMap((i) => [...i.item_ids, ...i.obstacle_ids, ...i.opening_ids]),
      ),
    [errors],
  );

  const showIssue = (issue: Issue) => {
    const item = issue.item_ids[0];
    if (item) setSelectedId(item);
    // Problems with only a door or obstacle are fixed on the Room tab.
    else setTab("room");
  };
  const summary = headline(report, freshness);

  const add = (spec: NewItem) => {
    const draft: Item = {
      ...spec,
      id: newId(),
      x_mm: 0,
      y_mm: 0,
      rotation_deg: 0,
      elevation_mm: 0,
      locked: false,
    };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    setSelectedId(item.id);
  };

  const duplicate = (source: Item) => {
    // A copy starts unlocked: locking is a choice about one particular item.
    const draft = { ...source, locked: false, id: newId(), name: `${source.name} copy`.slice(0, LIMITS.nameLength) };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    setSelectedId(item.id);
  };

  const dragging = state.gestureStart !== null;
  const save = useCallback(async () => {
    if (saving || dragging || !dirty || previewing) return;
    const snapshot = editorScene;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await api.saveScene(project.id, state.revision, snapshot);
      dispatch({ type: "saved", scene: snapshot, revision: result.revision });
    } catch (error) {
      setSaveError({
        message: messageOf(error),
        stale: error instanceof ApiError && error.code === "stale_revision",
        signedOut: isSignedOut(error),
      });
    } finally {
      setSaving(false);
    }
  }, [saving, dragging, dirty, previewing, editorScene, project.id, state.revision]);

  /** Run one request about a suggestion, reporting failure beside it. */
  const decide = async (work: () => Promise<void>) => {
    setDeciding(true);
    setDecisionError(null);
    try {
      await work();
    } catch (error) {
      setDecisionError(
        isSignedOut(error)
          ? "You’ve been signed out. Sign in again in another tab, then retry."
          : messageOf(error),
      );
    } finally {
      setDeciding(false);
      setSuggestionsVersion((n) => n + 1);
    }
  };

  const review = (proposal: Pick<ProposalSummary, "id">) =>
    void decide(async () => {
      setPreview(await api.proposal(project.id, proposal.id));
      setSelectedId(null);
    });

  const closePreview = () => {
    setPreview(null);
    setDecisionError(null);
    setSelectedId(null);
  };

  const applyPreview = (acceptConflicts: boolean) => {
    if (!preview || dirty) return;
    void decide(async () => {
      const result = await api.applyProposal(
        project.id, preview.id, state.revision, acceptConflicts,
      );
      // The scene and revision come from one server read, so they belong together.
      dispatch({ type: "applied", scene: result.project.scene, revision: result.project.revision });
      closePreview();
    });
  };

  const rejectPreview = () => {
    if (!preview) return;
    void decide(async () => {
      await api.rejectProposal(project.id, preview.id);
      closePreview();
    });
  };

  const undoSuggestion = (proposal: ProposalSummary) => {
    if (dirty) return;
    void decide(async () => {
      const result = await api.undoProposal(project.id, proposal.id, state.revision);
      dispatch({ type: "applied", scene: result.project.scene, revision: result.project.revision });
      setSelectedId(null);
    });
  };

  const previewRef = useRef(previewing);
  useEffect(() => {
    previewRef.current = previewing;
  }, [previewing]);

  // The latest `save`, for callers that must wait for a pending edit to apply first.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        // Leaving a half-typed field commits it. Save after React has applied
        // that edit, so it is part of what gets saved.
        const active = document.activeElement;
        if (active instanceof HTMLInputElement) active.blur();
        setTimeout(() => void saveRef.current(), 0);
        return;
      }
      // Inside a text field, undo belongs to the field. While previewing, the
      // hidden editor must not change under the user.
      if (event.target instanceof HTMLInputElement || previewRef.current) return;
      if (key === "z" || key === "y") {
        event.preventDefault();
        dispatch({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const saveState = saving ? "Saving…" : dirty ? "Unsaved changes" : `Saved · version ${state.revision}`;

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-sheet px-4 py-2.5">
        <Link
          href="/"
          className="btn"
          onClick={(event) => {
            if (dirty && !window.confirm("Leave without saving your changes?")) {
              event.preventDefault();
            }
          }}
        >
          ← Rooms
        </Link>
        <h1 className="font-display min-w-0 truncate text-lg font-semibold">{project.name}</h1>
        <p
          role="status"
          data-testid="fit-status"
          className={`rounded-full px-3 py-1 text-xs font-semibold ${TONE_CLASSES[summary.tone]}`}
        >
          <span aria-hidden="true" className="me-1.5">
            {TONE_MARKS[summary.tone]}
          </span>
          {summary.text}
        </p>

        <div className="ms-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted" data-testid="save-state">
            {previewing ? "Previewing" : saveState}
          </span>
          <button type="button" className="btn" disabled={!state.past.length || dragging || previewing}
            title="Undo (Ctrl+Z)" onClick={() => dispatch({ type: "undo" })}>
            Undo
          </button>
          <button type="button" className="btn" disabled={!state.future.length || dragging || previewing}
            title="Redo (Ctrl+Shift+Z)" onClick={() => dispatch({ type: "redo" })}>
            Redo
          </button>
          <button type="button" className="btn btn-primary" disabled={!dirty || saving || previewing}
            title="Save (Ctrl+S)" onClick={() => void save()}>
            Save
          </button>
        </div>
      </header>

      {previewing && (
        <p role="note" className="bg-accent-wash px-4 py-2 text-sm font-medium text-accent">
          Preview of a suggested change. Your room has not changed, and editing is paused.
          Dashed outlines show where things were.
        </p>
      )}

      {saveError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-conflict-wash px-4 py-2 text-sm text-conflict">
          <span>
            {saveError.signedOut
              ? "You’ve been signed out, so this isn’t saved. Your changes are still here. Sign in with the same account, then save again."
              : saveError.message}
          </span>
          {saveError.signedOut && (
            // A new tab, so this page and its unsaved changes stay as they are.
            <a className="btn" href={signInUrl("/signed-in")} target="_blank" rel="noreferrer">
              Sign in in a new tab
            </a>
          )}
          {saveError.stale && (
            <button type="button" className="btn"
              onClick={() => {
                if (window.confirm("Load the saved version? Your unsaved changes will be lost.")) {
                  onReload();
                }
              }}>
              Load the saved version
            </button>
          )}
          <button type="button" className="btn" onClick={() => setSaveError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[17rem_minmax(0,1fr)_19rem] lg:grid-rows-[minmax(0,1fr)]">
        <aside className="order-2 overflow-y-auto border-line p-4 lg:order-1 lg:border-e" aria-label="Furniture and room">
          {previewing && (
            <p className="text-sm text-muted">Close the preview to edit furniture or the room.</p>
          )}
          {/* Hidden, not removed, so half-filled forms survive a preview. */}
          <div hidden={previewing}>
          <div className="mb-4 grid grid-cols-2 rounded-md bg-wash p-0.5" role="group" aria-label="Edit">
            {(["furniture", "room"] as const).map((value) => (
              <button key={value} type="button" className="segment" aria-pressed={tab === value}
                onClick={() => setTab(value)}>
                {value === "furniture" ? "Furniture" : "Room"}
              </button>
            ))}
          </div>
          {/* Both stay mounted, so switching tabs doesn't discard a half-filled form. */}
          <div hidden={tab !== "furniture"}>
            <Library unit={scene.display_unit} full={full} onAdd={add} />
          </div>
          <div hidden={tab !== "room"}>
            <RoomPanel scene={editorScene} dispatch={dispatch} />
          </div>
          </div>
        </aside>

        <main className="order-1 flex min-h-[70dvh] flex-col lg:order-2 lg:min-h-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2">
            <div className="inline-flex rounded-md bg-wash p-0.5" role="group" aria-label="View">
              {(["plan", "split", "3d"] as const).map((mode) => (
                <button key={mode} type="button" className="segment" aria-pressed={view === mode}
                  onClick={() => setView(mode)}>
                  {mode === "plan" ? "Plan" : mode === "3d" ? "3D" : "Split"}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-md bg-wash p-0.5" role="group" aria-label="Units">
              {(["cm", "m", "mm"] as const).map((unit) => (
                <button key={unit} type="button" className="segment"
                  aria-pressed={scene.display_unit === unit}
                  // The unit is saved with the room, so it can't change mid-preview.
                  disabled={previewing}
                  onClick={() => dispatch({ type: "setUnit", unit })}>
                  {unit}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-xs font-medium" title="Hold Alt while dragging to skip snapping">
              <input type="checkbox" className="accent-(--color-accent)" checked={snap}
                onChange={(event) => setSnap(event.target.checked)} />
              Snap
            </label>
          </div>

          <div className={`grid min-h-0 flex-1 ${view === "split" ? "grid-rows-2 xl:grid-cols-2 xl:grid-rows-1" : ""}`}>
            {view !== "3d" && (
              <div className="relative min-h-72 border-line xl:border-e">
                <div className="absolute inset-0">
                  <PlanView
                    scene={scene}
                    frameScene={state.gestureStart ?? scene}
                    readOnly={previewing}
                    ghosts={ghosts}
                    selectedId={selectedId}
                    conflictIds={conflictIds}
                    conflicts={freshness === "current" ? errors : []}
                    snap={snap}
                    dispatch={dispatch}
                    onSelect={setSelectedId}
                    onShowRoom={() => setTab("room")}
                  />
                </div>
              </div>
            )}
            {view !== "plan" && (
              <div className="relative min-h-72">
                <div className="absolute inset-0">
                  <RoomView3D scene={scene} selectedId={selectedId} conflictIds={conflictIds}
                    onSelect={setSelectedId} />
                </div>
              </div>
            )}
          </div>
        </main>

        <aside className="order-3 space-y-6 overflow-y-auto border-line p-4 lg:border-s" aria-label="Details">
          {preview && (
            <ProposalReview
              key={preview.id}
              proposal={preview}
              unit={scene.display_unit}
              busy={deciding}
              failure={decisionError}
              applyBlocked={
                dirty
                  ? "Save or undo your own changes first. Applying would replace them."
                  : preview.base_revision !== state.revision
                    ? "This suggestion was made for an earlier version of the room."
                    : null
              }
              onApply={applyPreview}
              onReject={rejectPreview}
              onClose={closePreview}
            />
          )}
          <FitPanel report={report} freshness={freshness} onRetry={retry}
            onSelect={previewing ? (issue) => setSelectedId(issue.item_ids[0] ?? null) : showIssue} />
          {!preview && decisionError && (
            <p role="alert" className="text-sm text-conflict">{decisionError}</p>
          )}
          {/* Hidden, not removed, so a finished request is still there after a preview. */}
          <div hidden={previewing}>
            <AssistantPanel
              projectId={project.id}
              revision={state.revision}
              blocked={dirty ? "Save or undo your changes first." : null}
              onSuggestion={() => setSuggestionsVersion((n) => n + 1)}
              onReview={(id) => review({ id })}
            />
          </div>
          {!preview && (
            <SuggestionsPanel
              projectId={project.id}
              revision={state.revision}
              version={suggestionsVersion}
              busy={deciding}
              undoBlocked={dirty ? "Save or discard your own changes first." : null}
              onReview={review}
              onUndo={undoSuggestion}
            />
          )}
          {previewing ? null : selected ? (
            <Inspector
              // A new unit starts fresh fields: typed text never changes meaning.
              key={`${selected.id}:${scene.display_unit}`}
              item={selected}
              unit={scene.display_unit}
              full={full}
              onChange={(patch) => dispatch({ type: "update", id: selected.id, patch })}
              onDuplicate={() => duplicate(selected)}
              onRemove={() => {
                dispatch({ type: "remove", id: selected.id });
                setSelectedId(null);
              }}
            />
          ) : (
            <p className="text-sm text-muted">Select a piece of furniture to edit its sizes and position.</p>
          )}
          {scene.items.length > 0 && (
            <section aria-labelledby="inventory-title">
              <h2 id="inventory-title" className="eyebrow mb-2">
                In this room ({scene.items.length})
              </h2>
              <ul className="divide-y divide-line border-y border-line">
                {scene.items.map((item) => (
                  <li key={item.id}>
                    <button type="button"
                      className="flex w-full cursor-pointer justify-between gap-2 px-1 py-2 text-start text-sm hover:bg-wash aria-pressed:bg-accent-wash"
                      aria-pressed={item.id === selectedId}
                      onClick={() => setSelectedId(item.id)}>
                      <span className="truncate">{item.name}</span>
                      {conflictIds.has(item.id) && (
                        <span className="shrink-0 text-xs font-semibold text-conflict">✕ conflict</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
