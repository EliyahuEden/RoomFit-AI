"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { CommandPalette, type Command } from "@/components/CommandPalette";
import { CommentsPanel } from "@/features/collab/CommentsPanel";
import { pushToWall } from "@/lib/scene/align";
import { withUnit } from "@/lib/scene/units";
import { CubeIcon, PlanIcon, SplitIcon } from "@/components/icons";
import { SplitPane } from "@/components/SplitPane";
import { Tabs } from "@/components/Tabs";
import { AssistantPanel } from "@/features/assistant/AssistantPanel";
import { LayoutComparison } from "@/features/layouts/LayoutComparison";
import { LayoutOptionReview } from "@/features/layouts/LayoutOptionReview";
import { LayoutPanel } from "@/features/layouts/LayoutPanel";
import { ghostsBetween } from "@/features/history/ghosts";
import { HistoryPanel } from "@/features/history/HistoryPanel";
import { RevisionReview } from "@/features/history/RevisionReview";
import { ghostsOf } from "@/features/proposals/describe";
import { ProposalReview } from "@/features/proposals/ProposalReview";
import { SuggestionsPanel } from "@/features/proposals/SuggestionsPanel";
import {
  api,
  ApiError,
  isSignedOut,
  messageOf,
  signInUrl,
  surfaceUrl,
  type LayoutOption,
  type LayoutResponse,
  type ProposalDetail,
  type ProposalSummary,
  type RevisionDetail,
} from "@/lib/api";
import { findSpot } from "@/lib/scene/placement";
import { quickFit } from "@/lib/scene/quickfit";
import { initialState, isDirty, reducer } from "@/lib/scene/store";
import { LIMITS, type Issue, type Item, type ProjectDetail, type Scene } from "@/lib/scene/types";

import type { OpeningTemplate } from "@/lib/scene/manipulate";

import { FitPanel } from "./FitPanel";
import { OpeningPalette } from "./OpeningPalette";
import { ShortcutSheet } from "./ShortcutSheet";
import { SharePanel } from "../sharing/SharePanel";
import { Inspector } from "./Inspector";
import { Inventory } from "./Inventory";
import { Library, type NewItem } from "./Library";
import { PlanView } from "./PlanView";
import { ClearanceLegend, DEFAULT_WALKWAY_MM } from "./ClearanceLayer";
import { RoomPanel } from "./RoomPanel";
import { PhotoReference } from "../photos/PhotoReference";
import { RoomBuilder } from "../roombuilder/RoomBuilder";
import { RoomStatusBadge } from "./RoomStatus";
import type { RoomEditResult } from "@/lib/scene/roomEdit";
import { ShoppingPanel } from "./ShoppingPanel";
import { headline } from "./status";
import { StudioHeader } from "./StudioHeader";
import { useLiveValidation } from "./useLiveValidation";

// three.js is large and needs a browser, so it loads only when a 3D view is shown.
const RoomView3D = dynamic(() => import("./RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading 3D view…</p>,
});

type ViewMode = "plan" | "split" | "3d";
type RightTab = "fit" | "item" | "shopping" | "suggestions" | "history";

/** Something shown instead of the editor's own scene. It never changes the editor. */
type Viewing =
  | { kind: "proposal"; detail: ProposalDetail }
  | { kind: "revision"; detail: RevisionDetail }
  | { kind: "layouts"; result: LayoutResponse; seed: number }
  | { kind: "layout"; result: LayoutResponse; seed: number; option: LayoutOption };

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

const VIEW_MODES = [
  { value: "plan", label: "Plan", Icon: PlanIcon },
  { value: "split", label: "Split", Icon: SplitIcon },
  { value: "3d", label: "3D", Icon: CubeIcon },
] as const;

export function Studio({ project, onReload }: { project: ProjectDetail; onReload: () => void }) {
  const [state, dispatch] = useReducer(reducer, project, (p) =>
    initialState(p.scene, p.revision),
  );
  const editorScene = state.present;
  const dirty = isDirty(state);
  const live = useLiveValidation(editorScene, project.report, state.gestureStart !== null);

  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  // In a suggestion's review: the suggestion whose "before" is shown instead of after.
  const [beforeOf, setBeforeOf] = useState<string | null>(null);
  const showingBefore = viewing?.kind === "proposal" && beforeOf === viewing.detail.id;
  // Text put in the assistant's box by "Refine", with a counter so the same text twice still lands.
  const [assistantDraft, setAssistantDraft] = useState<{ text: string; nonce: number } | null>(null);
  const previewing = viewing !== null;

  /** What is drawn instead of the editor's scene. The layout list draws none. */
  const viewed = useMemo(() => {
    if (!viewing || viewing.kind === "layouts") return null;
    if (viewing.kind === "proposal" && showingBefore) {
      return { scene: editorScene, report: viewing.detail.base_report, ghosts: [] };
    }
    if (viewing.kind === "proposal") {
      return {
        scene: viewing.detail.candidate_scene,
        report: viewing.detail.candidate_report,
        ghosts: ghostsOf(viewing.detail.changes),
      };
    }
    const shown = viewing.kind === "revision" ? viewing.detail : viewing.option;
    return {
      scene: shown.scene,
      report: shown.report,
      ghosts: ghostsBetween(editorScene.items, shown.scene.items),
    };
  }, [viewing, editorScene, showingBefore]);
  const scene = useMemo(
    () =>
      viewed ? { ...viewed.scene, display_unit: editorScene.display_unit } : editorScene,
    [viewed, editorScene],
  );
  const report = viewed ? viewed.report : live.report;
  const freshness = viewed ? "current" : live.freshness;
  const ghosts = viewed?.ghosts;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  // "Edit walls": the room builder replaces the plan; 3D previews its draft.
  const [wallEditing, setWallEditing] = useState(false);
  const [wallDraft, setWallDraft] = useState<RoomEditResult | null>(null);
  /** A room suggested from the photos, opened in the builder for checking. */
  const [suggested, setSuggested] = useState<{ scene: Scene; notes: string[] } | null>(null);
  const [chosenView, setView] = useState<ViewMode | null>(null);
  const wide = useIsWide();
  const view = chosenView ?? (wide ? "split" : "plan");
  const [snap, setSnap] = useState(true);
  const [clearance, setClearance] = useState(false);
  // A room started from photos opens on its measurements and photos.
  const [leftTab, setLeftTab] = useState<"furniture" | "room">(
    project.scene.room.size_estimated ? "room" : "furniture",
  );
  const [rightTab, setRightTab] = useState<RightTab>("fit");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** A door or window waiting for a click on a wall. */
  const [placing, setPlacing] = useState<OpeningTemplate | null>(null);
  const router = useRouter();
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

  // While a piece is dragged, the 3D view tints what the quick local check finds.
  const liveConflictIds = useMemo(() => {
    if (!state.gestureStart || !selectedId) return conflictIds;
    const quick = quickFit(editorScene, selectedId);
    if (!quick.outside && quick.overlaps.length === 0) return conflictIds;
    return new Set([...conflictIds, selectedId, ...quick.overlaps]);
  }, [state.gestureStart, selectedId, editorScene, conflictIds]);

  /** Choosing an item on the plan, in 3D or in the list opens its details. */
  const selectItem = (id: string | null) => {
    setSelectedId(id);
    if (id && !previewing) setRightTab("item");
  };

  const showIssue = (issue: Issue) => {
    const item = issue.item_ids[0];
    // Stays on the Fit tab: the plan highlights the item, the message stays readable.
    if (item) setSelectedId(item);
    // Problems with only a door or obstacle are fixed on the Room tab.
    else setLeftTab("room");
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
      shopping: null,
    };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    selectItem(item.id);
  };

  const duplicate = (source: Item) => {
    // A copy starts unlocked: locking is a choice about one particular item.
    const draft = {
      ...source,
      locked: false,
      id: newId(),
      name: `${source.name} copy`.slice(0, LIMITS.nameLength),
    };
    const item = { ...draft, ...findSpot(scene, draft) };
    dispatch({ type: "add", item });
    selectItem(item.id);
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

  /** Run one request about a suggestion or version, reporting failure beside it. */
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

  const closeViewing = () => {
    setViewing(null);
    setDecisionError(null);
    setSelectedId(null);
  };

  const review = (proposal: Pick<ProposalSummary, "id">) =>
    void decide(async () => {
      setViewing({ kind: "proposal", detail: await api.proposal(project.id, proposal.id) });
      setSelectedId(null);
    });

  const viewRevision = (revision: number) =>
    void decide(async () => {
      setViewing({ kind: "revision", detail: await api.revision(project.id, revision) });
      setSelectedId(null);
    });

  /** The server wrote a new revision; the editor adopts it as one undoable step. */
  const adopt = (detail: ProjectDetail) =>
    dispatch({ type: "applied", scene: detail.scene, revision: detail.revision });

  const applyPreview = (acceptConflicts: boolean, acceptDisruptive: boolean) => {
    if (viewing?.kind !== "proposal" || dirty) return;
    const { id } = viewing.detail;
    void decide(async () => {
      const result = await api.applyProposal(
        project.id,
        id,
        state.revision,
        acceptConflicts,
        acceptDisruptive,
      );
      // The scene and revision come from one server read, so they belong together.
      adopt(result.project);
      closeViewing();
    });
  };

  const rejectPreview = () => {
    if (viewing?.kind !== "proposal") return;
    const { id } = viewing.detail;
    void decide(async () => {
      await api.rejectProposal(project.id, id);
      closeViewing();
    });
  };

  const restore = () => {
    if (viewing?.kind !== "revision" || dirty) return;
    const { revision } = viewing.detail;
    void decide(async () => {
      adopt(await api.restoreRevision(project.id, revision, state.revision));
      closeViewing();
    });
  };

  const showLayouts = (result: LayoutResponse, seed: number) => {
    setViewing({ kind: "layouts", result, seed });
    setDecisionError(null);
    setSelectedId(null);
  };

  const moreLayouts = () => {
    if (viewing?.kind !== "layouts") return;
    const seed = viewing.seed + 1;
    void decide(async () => {
      showLayouts(await api.layouts(project.id, state.revision, seed), seed);
    });
  };

  const chooseLayout = () => {
    if (viewing?.kind !== "layout" || dirty) return;
    const { option } = viewing;
    void decide(async () => {
      const detail = await api.createProposal(
        project.id,
        state.revision,
        `Layout option ${option.label}: ${option.profile_label}`,
        option.operations,
      );
      setViewing({ kind: "proposal", detail });
    });
  };

  const undoSuggestion = (proposal: ProposalSummary) => {
    if (dirty) return;
    void decide(async () => {
      const result = await api.undoProposal(project.id, proposal.id, state.revision);
      adopt(result.project);
      setSelectedId(null);
    });
  };

  const previewRef = useRef(previewing);
  useEffect(() => {
    previewRef.current = previewing;
  }, [previewing]);

  // The latest selection and editing actions, for the window-wide shortcuts below.
  const shortcutRef = useRef<{ selected: Item | null; duplicate: (item: Item) => void }>({
    selected: null,
    duplicate: () => {},
  });
  useEffect(() => {
    shortcutRef.current = { selected, duplicate };
  });

  // The latest `save`, for callers that must wait for a pending edit to apply first.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable === true;
      if (!(event.ctrlKey || event.metaKey)) {
        if (typing || event.altKey) return;
        if (event.key === "?") {
          event.preventDefault();
          setShortcutsOpen(true);
          return;
        }
        if (event.key === "Escape") {
          setPlacing(null);
          return;
        }
        if (previewRef.current) return;
        const item = shortcutRef.current.selected;
        if (!item) return;
        if (event.key.toLowerCase() === "l") {
          event.preventDefault();
          dispatch({ type: "update", id: item.id, patch: { locked: !item.locked } });
        } else if (event.key === "[" || event.key === "]") {
          event.preventDefault();
          const turn = event.key === "]" ? 15 : -15;
          dispatch({ type: "update", id: item.id,
            patch: { rotation_deg: (((Math.round(item.rotation_deg / 15) * 15 + turn) % 360) + 360) % 360 } });
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "d" && !typing && !previewRef.current) {
        event.preventDefault();
        const item = shortcutRef.current.selected;
        if (item) shortcutRef.current.duplicate(item);
        return;
      }
      if (key === "k") {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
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

  const saveState = previewing
    ? "Previewing"
    : saving
      ? "Saving…"
      : dirty
        ? "Unsaved changes"
        : `Saved · version ${state.revision}`;

  const closeWalls = () => {
    setWallEditing(false);
    setWallDraft(null);
    setSuggested(null);
  };
  const plan = wallEditing ? (
    <div className="absolute inset-0">
      <RoomBuilder key={suggested ? "suggested" : "own"} scene={suggested?.scene ?? editorScene}
        unit={editorScene.display_unit} onDraft={setWallDraft}
        onCancel={closeWalls}
        onDone={(edited) => {
          if (suggested) dispatch({ type: "replaceRoom", scene: edited });
          else dispatch({ type: "editWalls", room: edited.room, items: edited.items, obstacles: edited.obstacles });
          closeWalls();
        }} />
    </div>
  ) : (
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
        clearance={clearance}
        dispatch={dispatch}
        onSelect={selectItem}
        onShowRoom={() => setLeftTab("room")}
        placing={previewing ? null : placing}
        onPlaced={() => setPlacing(null)}
      />
    </div>
  );
  const threeD = (
    <div className="absolute inset-0">
      <RoomView3D scene={wallEditing && wallDraft ? wallDraft.scene : scene} selectedId={selectedId}
        conflictIds={liveConflictIds} onSelect={selectItem}
        dispatch={previewing || wallEditing ? undefined : dispatch}
        surfaceUrl={(id) => surfaceUrl(project.id, id)} />
    </div>
  );

  const editing = !previewing && !dragging;
  // Leaving by command asks first, like the header's Rooms link.
  const leave = (path: string) => {
    if (!dirty || window.confirm("Leave without saving your changes?")) router.push(path);
  };
  const commands: Command[] = [
    { id: "save", group: "Room", label: "Save", hint: "Ctrl S", run: () => void save() },
    ...(editing && state.past.length ? [{ id: "undo", group: "Room", label: "Undo", hint: "Ctrl Z",
      run: () => dispatch({ type: "undo" }) }] : []),
    ...(editing && state.future.length ? [{ id: "redo", group: "Room", label: "Redo", hint: "Ctrl Shift Z",
      run: () => dispatch({ type: "redo" }) }] : []),
    ...VIEW_MODES.map(({ value, label }) => ({ id: `view-${value}`, group: "View", label: `${label} view`,
      run: () => setView(value) })),
    { id: "snap", group: "View", label: snap ? "Turn snapping off" : "Turn snapping on", run: () => setSnap(!snap) },
    { id: "clearance", group: "View", label: clearance ? "Hide the clearance map" : "Show the clearance map",
      run: () => setClearance(!clearance) },
    { id: "furniture", group: "Panels", label: "Add furniture", run: () => setLeftTab("furniture") },
    { id: "room", group: "Panels", label: "Room measurements, doors and photos", run: () => setLeftTab("room") },
    { id: "fit", group: "Panels", label: "Fit check", run: () => setRightTab("fit") },
    { id: "suggestions", group: "Panels", label: "Suggestions and layout options", run: () => setRightTab("suggestions") },
    { id: "history", group: "Panels", label: "History and comments", run: () => setRightTab("history") },
    { id: "shopping", group: "Panels", label: "Shopping list and budget", run: () => setRightTab("shopping") },
    ...(editing ? (["door", "window"] as const).map((template) => ({
      id: `place-${template}`, group: "Room", label: `Add a ${template} on a wall`,
      run: () => {
        setLeftTab("room");
        setPlacing(template);
        if (view === "3d") setView("split");
      },
    })) : []),
    { id: "shortcuts", group: "Help", label: "Keyboard shortcuts", hint: "?", run: () => setShortcutsOpen(true) },
    { id: "print", group: "Share", label: "Printable plan of the saved version",
      run: () => leave(`/studio/${project.id}/print`) },
    ...(selected && editing ? [
      { id: "rotate", group: selected.name, label: "Rotate 90° right",
        run: () => dispatch({ type: "update", id: selected.id,
          patch: { rotation_deg: (selected.rotation_deg + 90) % 360 } }) },
      { id: "duplicate", group: selected.name, label: "Duplicate", hint: "Ctrl D", run: () => duplicate(selected) },
      { id: "lock", group: selected.name, label: selected.locked ? "Unlock" : "Lock in place", hint: "L",
        run: () => dispatch({ type: "update", id: selected.id, patch: { locked: !selected.locked } }) },
      ...(["left", "right", "top", "bottom"] as const).flatMap((side) => {
        const spot = pushToWall(selected, scene.room, side);
        return spot ? [{ id: `push-${side}`, group: selected.name, label: `Push against the ${side} wall`,
          run: () => dispatch({ type: "update", id: selected.id, patch: spot }) }] : [];
      }),
      { id: "remove", group: selected.name, label: "Remove from room", run: () => {
        dispatch({ type: "remove", id: selected.id });
        setSelectedId(null);
      } },
    ] : []),
    { id: "rooms", group: "Go to", label: "Your rooms", run: () => leave("/") },
    { id: "account", group: "Go to", label: "Account", run: () => leave("/account") },
  ];

  const fitPanel = (
    <FitPanel report={report} freshness={freshness} onRetry={live.retry}
      onSelect={previewing ? (issue) => setSelectedId(issue.item_ids[0] ?? null) : showIssue} />
  );

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <StudioHeader
        name={project.name}
        status={summary}
        saveState={saveState}
        dirty={dirty}
        canUndo={state.past.length > 0 && !dragging && !previewing}
        canRedo={state.future.length > 0 && !dragging && !previewing}
        canSave={dirty && !saving && !previewing}
        onUndo={() => dispatch({ type: "undo" })}
        onRedo={() => dispatch({ type: "redo" })}
        onSave={() => void save()}
        // Links and people are the owner's to manage.
        share={project.role === "owner"
          ? <SharePanel projectId={project.id} revision={state.revision} dirty={dirty} />
          : <span className="me-1 rounded-full bg-wash px-2 py-0.5 text-xs text-muted">Shared with you · editor</span>}
        onCommands={() => setPaletteOpen(true)}
      />
      <CommandPalette open={paletteOpen} commands={commands} onClose={() => setPaletteOpen(false)} />
      <ShortcutSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {viewing && (
        <p role="note" className="bg-accent-wash px-4 py-2 text-sm font-medium text-accent">
          {viewing.kind === "proposal"
            ? "Preview of a suggested change. Your room has not changed, and editing is paused. Dashed outlines show where things were."
            : viewing.kind === "revision"
              ? `Viewing version ${viewing.detail.revision}. Your room has not changed, and editing is paused. Dashed outlines show where things are now.`
              : viewing.kind === "layouts"
                ? "Layout options. Your room has not changed, and editing is paused."
                : `Preview of layout option ${viewing.option.label}. Your room has not changed, and editing is paused. Dashed outlines show where things are now.`}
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

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[17rem_minmax(0,1fr)_21rem] lg:grid-rows-[minmax(0,1fr)]">
        <aside className="order-2 overflow-y-auto border-line bg-sheet p-4 lg:order-1 lg:border-e" aria-label="Furniture and room">
          {previewing && (
            <p className="text-sm text-muted">Close the preview to edit furniture or the room.</p>
          )}
          {wallEditing && !previewing && (
            <div className="space-y-4">
              {suggested ? (
                <div className="space-y-1.5 rounded-sm bg-caution-wash p-3 text-sm" data-testid="suggested-room">
                  <p className="font-semibold text-caution">A suggested room, estimated from your photos</p>
                  <p className="text-xs text-ink">
                    Check every wall, door and window against the room. Nothing changes until you
                    press Done; then it stays marked estimated until you measure it.
                  </p>
                  {suggested.notes.length > 0 && (
                    <ul className="list-disc ps-4 text-xs text-muted">
                      {suggested.notes.map((note) => <li key={note}>{note}</li>)}
                    </ul>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted">
                  Editing walls. Doors and windows move with their walls. Press Done to keep the new
                  shape as one change you can undo, or Cancel.
                </p>
              )}
              <PhotoReference projectId={project.id} />
            </div>
          )}
          {/* Hidden, not removed, so half-filled forms survive a preview. */}
          <div hidden={previewing || wallEditing}>
            <div className="mb-4 grid grid-cols-2 rounded-xs bg-wash p-0.5" role="group" aria-label="Edit">
              {(["furniture", "room"] as const).map((value) => (
                <button key={value} type="button" className="segment justify-center"
                  aria-pressed={leftTab === value} onClick={() => setLeftTab(value)}>
                  {value === "furniture" ? "Furniture" : "Room"}
                </button>
              ))}
            </div>
            {/* Both stay mounted, so switching tabs doesn't discard a half-filled form. */}
            <div hidden={leftTab !== "furniture"}>
              <Library unit={scene.display_unit} full={full} onAdd={add} />
            </div>
            <div hidden={leftTab !== "room"} className="space-y-6">
              <OpeningPalette placing={placing}
                disabled={editorScene.room.openings.length >= LIMITS.openings}
                onPlace={(template) => {
                  setPlacing(template);
                  // Placing needs the plan on screen.
                  if (template && view === "3d") setView("split");
                }} />
              <RoomPanel projectId={project.id} scene={editorScene} dispatch={dispatch}
                onEditWalls={() => {
                  setSelectedId(null);
                  setPlacing(null);
                  setSuggested(null);
                  setWallEditing(true);
                  // The builder needs the plan on screen.
                  if (view === "3d") setView("split");
                }}
                onSuggestedRoom={(room, notes) => {
                  setSelectedId(null);
                  setPlacing(null);
                  setSuggested({ scene: { ...editorScene, room }, notes });
                  setWallEditing(true);
                  if (view === "3d") setView("split");
                }} />
            </div>
          </div>
        </aside>

        <main className="order-1 flex min-h-[70dvh] flex-col lg:order-2 lg:min-h-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2">
            <div className="inline-flex rounded-xs bg-wash p-0.5" role="group" aria-label="View">
              {VIEW_MODES.map(({ value, label, Icon }) => (
                <button key={value} type="button" className="segment" aria-pressed={view === value}
                  onClick={() => setView(value)}>
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
            <RoomStatusBadge scene={editorScene} onOpen={() => setLeftTab("room")} />
            <div className="inline-flex rounded-xs bg-wash p-0.5" role="group" aria-label="Units">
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
              <input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} />
              Snap
            </label>
            <label className="flex items-center gap-1.5 text-xs font-medium" title="Shade the plan by free width">
              <input type="checkbox" checked={clearance} onChange={(event) => setClearance(event.target.checked)} />
              Clearance map
            </label>
          </div>
          {clearance && view !== "3d" && (
            <div className="border-b border-line px-3 py-1.5">
              <ClearanceLegend walkwayMm={editorScene.rules.walkway_width_mm ?? DEFAULT_WALKWAY_MM}
                format={(mm) => withUnit(mm, scene.display_unit)} />
            </div>
          )}

          <div className="relative min-h-0 flex-1">
            {viewing?.kind === "layouts" ? (
              <div className="absolute inset-0">
                <LayoutComparison
                  result={viewing.result}
                  unit={editorScene.display_unit}
                  busy={deciding}
                  onPreview={(option) => setViewing({ ...viewing, kind: "layout", option })}
                  onMore={moreLayouts}
                  onClose={closeViewing}
                />
              </div>
            ) : view === "split" ? (
              <SplitPane horizontal={wide} label="Resize plan and 3D view" first={plan} second={threeD} />
            ) : (
              <div className="absolute inset-0">{view === "plan" ? plan : threeD}</div>
            )}
          </div>
        </main>

        <aside className="order-3 flex min-h-0 flex-col border-line bg-sheet lg:border-s" aria-label="Details">
          {viewing ? (
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
              {viewing.kind === "proposal" ? (
                <ProposalReview
                  key={viewing.detail.id}
                  proposal={viewing.detail}
                  unit={scene.display_unit}
                  busy={deciding}
                  failure={decisionError}
                  applyBlocked={
                    dirty
                      ? "Save or undo your own changes first. Applying would replace them."
                      : viewing.detail.base_revision !== state.revision
                        ? "This suggestion was made for an earlier version of the room."
                        : null
                  }
                  onApply={applyPreview}
                  onReject={rejectPreview}
                  onClose={closeViewing}
                  showingBefore={showingBefore}
                  onShowBefore={(before) => setBeforeOf(before ? viewing.detail.id : null)}
                  onRefine={
                    viewing.detail.source === "assistant"
                      ? () => {
                          setAssistantDraft({
                            text: `About “${viewing.detail.title}”: `,
                            nonce: Date.now(),
                          });
                          closeViewing();
                          setRightTab("suggestions");
                        }
                      : undefined
                  }
                />
              ) : viewing.kind === "layouts" ? (
                <div className="space-y-2 text-sm">
                  <h2 className="text-lg font-semibold">Choosing a layout</h2>
                  <p className="text-muted">
                    Preview an option to see it on your plan and in 3D. Then you can review it in
                    full and apply it, or come back here.
                  </p>
                  {decisionError && (
                    <p role="alert" className="text-sm text-conflict">{decisionError}</p>
                  )}
                </div>
              ) : viewing.kind === "layout" ? (
                <LayoutOptionReview
                  key={viewing.option.label}
                  option={viewing.option}
                  unit={scene.display_unit}
                  busy={deciding}
                  failure={decisionError}
                  blocked={
                    viewing.result.base_revision !== state.revision
                      ? "These options were made for an earlier version of the room."
                      : null
                  }
                  onChoose={chooseLayout}
                  onBack={() =>
                    setViewing({ kind: "layouts", result: viewing.result, seed: viewing.seed })
                  }
                />
              ) : (
                <RevisionReview
                  key={viewing.detail.revision}
                  detail={viewing.detail}
                  busy={deciding}
                  failure={decisionError}
                  blocked={dirty ? "Save or undo your own changes first. Restoring would replace them." : null}
                  onRestore={restore}
                  onClose={closeViewing}
                />
              )}
              {viewing.kind !== "layouts" && fitPanel}
            </div>
          ) : null}
          {/* Kept mounted while viewing, so a half-typed request or list survives. */}
          <div className={viewing ? "hidden" : "flex min-h-0 flex-1 flex-col *:flex-1"}>
            <Tabs<RightTab>
              label="Details"
              value={rightTab}
              onChange={setRightTab}
              tabs={[
                {
                  value: "fit",
                  label: "Fit",
                  badge:
                    freshness === "current" && errors.length > 0 ? (
                      <span className="rounded-full bg-conflict-wash px-1.5 text-xs text-conflict">
                        {errors.length}
                      </span>
                    ) : undefined,
                },
                { value: "item", label: "Item" },
                { value: "shopping", label: "Shopping" },
                { value: "suggestions", label: "Suggestions" },
                { value: "history", label: "History" },
              ]}
              panels={{
                fit: fitPanel,
                item: (
                  <div className="space-y-6">
                    {selected ? (
                      <Inspector
                        // A new unit starts fresh fields: typed text never changes meaning.
                        key={`${selected.id}:${scene.display_unit}`}
                        item={selected}
                        room={scene.room}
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
                      <p className="text-sm text-muted">
                        Select a piece of furniture on the plan, in 3D or below to edit it.
                      </p>
                    )}
                    <Inventory items={scene.items} selectedId={selectedId}
                      conflictIds={conflictIds} onSelect={selectItem} />
                  </div>
                ),
                shopping: (
                  <ShoppingPanel items={scene.items} budget={scene.budget ?? null}
                    conflictIds={conflictIds}
                    onItem={(id, shopping) => dispatch({ type: "update", id, patch: { shopping } })}
                    onBudget={(budget) => dispatch({ type: "setBudget", budget })}
                    onSelect={selectItem} />
                ),
                suggestions: (
                  <div className="space-y-6">
                    {decisionError && (
                      <p role="alert" className="text-sm text-conflict">{decisionError}</p>
                    )}
                    <LayoutPanel
                      projectId={project.id}
                      revision={state.revision}
                      items={editorScene.items}
                      blocked={dirty ? "Save or undo your changes first." : null}
                      onResult={showLayouts}
                    />
                    <AssistantPanel
                      projectId={project.id}
                      revision={state.revision}
                      blocked={dirty ? "Save or undo your changes first." : null}
                      draft={assistantDraft}
                      onSuggestion={() => setSuggestionsVersion((n) => n + 1)}
                      onReview={(id) => review({ id })}
                    />
                    <SuggestionsPanel
                      projectId={project.id}
                      revision={state.revision}
                      version={suggestionsVersion}
                      busy={deciding}
                      undoBlocked={dirty ? "Save or discard your own changes first." : null}
                      onReview={review}
                      onUndo={undoSuggestion}
                    />
                  </div>
                ),
                history: (
                  <div className="space-y-3">
                    <CommentsPanel projectId={project.id} isOwner={project.role === "owner"} />
                    {decisionError && (
                      <p role="alert" className="text-sm text-conflict">{decisionError}</p>
                    )}
                    <HistoryPanel projectId={project.id} revision={state.revision}
                      busy={deciding} onView={viewRevision} />
                  </div>
                ),
              }}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
