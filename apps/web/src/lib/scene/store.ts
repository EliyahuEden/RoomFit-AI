/**
 * The single in-memory scene with undo history. The 2D plan and the 3D view both
 * render `present`; neither keeps positions of its own.
 */
import { withStatus, type GeometryStatus } from "./calibrate";
import type { Budget, DisplayUnit, Item, Obstacle, Opening, Point, Room, Rules, Scene } from "./types";

export const HISTORY_LIMIT = 100;

export type EditorState = {
  past: Scene[];
  present: Scene;
  future: Scene[];
  /** Scene as of the last successful load or save. */
  saved: Scene;
  revision: number;
  /** Scene when the current drag began; non-null while dragging. */
  gestureStart: Scene | null;
};

export type ItemPatch = Partial<Omit<Item, "id">>;

export type Action =
  | { type: "add"; item: Item }
  | { type: "update"; id: string; patch: ItemPatch }
  | { type: "remove"; id: string }
  | { type: "setUnit"; unit: DisplayUnit }
  | { type: "setOpenings"; openings: Opening[] }
  | { type: "setObstacles"; obstacles: Obstacle[] }
  | { type: "setRules"; rules: Rules }
  | { type: "setBudget"; budget: Budget | null }
  | { type: "setFeaturesConfirmed"; confirmed: boolean }
  | { type: "setSizeEstimated"; estimated: boolean }
  /** How the room's shape was obtained; the estimate flag follows. */
  | { type: "setGeometryStatus"; status: GeometryStatus }
  /** Wall and floor colours and textures. Only the views read them. */
  | { type: "setRoomLook"; look: Room["look"] }
  /** A whole scene from a room edit that changes more than walls (scaling to a wall). */
  | { type: "replaceRoom"; scene: Scene }
  /** New room measurements. Openings and furniture keep their positions. */
  | { type: "setRoom"; vertices: Point[]; ceiling_height_mm: number }
  /**
   * Walls edited in the room builder: the outline, the openings carried along
   * and, if the room had to shift on the sheet, furniture and obstacles too.
   */
  | { type: "editWalls"; room: Pick<Scene["room"], "vertices" | "openings">; items: Item[]; obstacles: Obstacle[] }
  | { type: "gestureBegin" }
  /** Moving, turning or resizing one item while dragging. */
  | { type: "gestureMove"; id: string; x_mm?: number; y_mm?: number; patch?: ItemPatch }
  /** Moving or resizing a door or window while dragging. */
  | { type: "gestureOpenings"; openings: Opening[] }
  | { type: "gestureEnd" }
  | { type: "gestureCancel" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; scene: Scene; revision: number }
  /** The server wrote a new revision for an approved (or undone) suggestion. */
  | { type: "applied"; scene: Scene; revision: number }
  | { type: "load"; scene: Scene; revision: number };

const ALLOWED_DURING_GESTURE = new Set<Action["type"]>([
  "gestureBegin",
  "gestureMove",
  "gestureOpenings",
  "gestureEnd",
  "gestureCancel",
  "saved",
  "load",
]);

/** One undoable step that replaces part of the scene, if it actually differs. */
function replace(state: EditorState, patch: Partial<Scene>): EditorState {
  const next = { ...state.present, ...patch };
  return sameValue(next, state.present) ? state : commit(state, next);
}

export function initialState(scene: Scene, revision: number): EditorState {
  return { past: [], present: scene, future: [], saved: scene, revision, gestureStart: null };
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

export const isDirty = (state: EditorState) => !sameValue(state.present, state.saved);

function patchItem(scene: Scene, id: string, patch: ItemPatch): Scene {
  let changed = false;
  const items = scene.items.map((item) => {
    if (item.id !== id) return item;
    const next = { ...item, ...patch };
    if (sameValue(next, item)) return item;
    changed = true;
    return next;
  });
  return changed ? { ...scene, items } : scene;
}

/** Record `next` as one undoable step. */
function commit(state: EditorState, next: Scene): EditorState {
  if (next === state.present) return state;
  return {
    ...state,
    past: [...state.past, state.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

export function reducer(state: EditorState, action: Action): EditorState {
  // While dragging, only the drag itself and bookkeeping may change the scene.
  if (state.gestureStart && !ALLOWED_DURING_GESTURE.has(action.type)) return state;
  switch (action.type) {
    case "add":
      return commit(state, { ...state.present, items: [...state.present.items, action.item] });
    case "update":
      return commit(state, patchItem(state.present, action.id, action.patch));
    case "remove": {
      const items = state.present.items.filter((item) => item.id !== action.id);
      return items.length === state.present.items.length
        ? state
        : commit(state, { ...state.present, items });
    }
    case "setOpenings":
      return replace(state, { room: { ...state.present.room, openings: action.openings } });
    case "setRoom":
      return replace(state, {
        room: {
          ...state.present.room,
          vertices: action.vertices,
          ceiling_height_mm: action.ceiling_height_mm,
          // New measurements need a fresh look at what is in the room.
          features_confirmed: false,
        },
      });
    case "editWalls":
      return replace(state, {
        room: {
          ...state.present.room,
          vertices: action.room.vertices,
          openings: action.room.openings,
          features_confirmed: false,
        },
        items: action.items,
        obstacles: action.obstacles,
      });
    case "setSizeEstimated":
      return replace(state, {
        room:
          state.present.room.geometry_status == null
            ? { ...state.present.room, size_estimated: action.estimated }
            : withStatus(state.present.room, action.estimated ? "estimated" : "measured"),
      });
    case "setGeometryStatus":
      return replace(state, { room: withStatus(state.present.room, action.status) });
    case "setRoomLook":
      return replace(state, { room: { ...state.present.room, look: action.look } });
    case "replaceRoom":
      return replace(state, {
        room: action.scene.room,
        items: action.scene.items,
        obstacles: action.scene.obstacles,
      });
    case "setFeaturesConfirmed":
      return replace(state, {
        room: { ...state.present.room, features_confirmed: action.confirmed },
      });
    case "setObstacles":
      return replace(state, { obstacles: action.obstacles });
    case "setRules":
      return replace(state, { rules: action.rules });
    case "setBudget":
      return replace(state, { budget: action.budget });
    case "setUnit": {
      // A display preference, not an edit: applied to all history so undo never flips it.
      const apply = (scene: Scene): Scene => ({ ...scene, display_unit: action.unit });
      return {
        ...state,
        past: state.past.map(apply),
        present: apply(state.present),
        future: state.future.map(apply),
      };
    }
    case "gestureBegin":
      return state.gestureStart ? state : { ...state, gestureStart: state.present };
    case "gestureMove": {
      if (!state.gestureStart) return state;
      const patch: ItemPatch = { ...action.patch };
      if (action.x_mm !== undefined) patch.x_mm = action.x_mm;
      if (action.y_mm !== undefined) patch.y_mm = action.y_mm;
      const present = patchItem(state.present, action.id, patch);
      return present === state.present ? state : { ...state, present };
    }
    case "gestureOpenings": {
      if (!state.gestureStart) return state;
      const room = { ...state.present.room, openings: action.openings };
      return sameValue(room, state.present.room)
        ? state
        : { ...state, present: { ...state.present, room } };
    }
    case "gestureEnd": {
      const start = state.gestureStart;
      if (!start) return state;
      if (sameValue(start, state.present)) {
        return { ...state, present: start, gestureStart: null };
      }
      // The whole drag becomes exactly one undo step.
      return { ...commit({ ...state, present: start }, state.present), gestureStart: null };
    }
    case "gestureCancel":
      return state.gestureStart
        ? { ...state, present: state.gestureStart, gestureStart: null }
        : state;
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
      };
    }
    case "redo": {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { ...state, past: [...state.past, state.present], present: next, future: rest };
    }
    case "saved":
      // `present` is left alone: the user may have kept editing during the save.
      return { ...state, saved: action.scene, revision: action.revision };
    case "applied":
      // Recorded as an editor step too, so Ctrl+Z goes back to the earlier layout.
      // It is saved already; undoing it here is an unsaved edit like any other.
      return { ...commit(state, action.scene), saved: action.scene, revision: action.revision };
    case "load":
      return initialState(action.scene, action.revision);
  }
}
