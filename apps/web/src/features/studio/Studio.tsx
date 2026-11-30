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

import { api, ApiError, isSignedOut, messageOf, signInUrl } from "@/lib/api";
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
  const scene = state.present;
  const dirty = isDirty(state);
  const { report, freshness, retry } = useLiveValidation(scene, project.report);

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
    };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    setSelectedId(item.id);
  };

  const duplicate = (source: Item) => {
    const draft = { ...source, id: newId(), name: `${source.name} copy`.slice(0, LIMITS.nameLength) };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    setSelectedId(item.id);
  };

  const dragging = state.gestureStart !== null;
  const save = useCallback(async () => {
    if (saving || dragging || !dirty) return;
    const snapshot = scene;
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
  }, [saving, dragging, dirty, scene, project.id, state.revision]);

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
      // Inside a text field, undo belongs to the field.
      if (event.target instanceof HTMLInputElement) return;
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
            {saveState}
          </span>
          <button type="button" className="btn" disabled={!state.past.length || dragging}
            title="Undo (Ctrl+Z)" onClick={() => dispatch({ type: "undo" })}>
            Undo
          </button>
          <button type="button" className="btn" disabled={!state.future.length || dragging}
            title="Redo (Ctrl+Shift+Z)" onClick={() => dispatch({ type: "redo" })}>
            Redo
          </button>
          <button type="button" className="btn btn-primary" disabled={!dirty || saving}
            title="Save (Ctrl+S)" onClick={() => void save()}>
            Save
          </button>
        </div>
      </header>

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
            <RoomPanel scene={scene} dispatch={dispatch} />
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
          <FitPanel report={report} freshness={freshness} onRetry={retry} onSelect={showIssue} />
          {selected ? (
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
