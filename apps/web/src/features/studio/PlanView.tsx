"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";

import { FitIcon, MinusIcon, PlusIcon } from "@/components/icons";
import type { Ghost } from "@/features/proposals/describe";
import { panBy, viewOf, zoomAbout, type Camera, type Frame } from "@/lib/scene/camera";

import { footprint, itemBounds, roomBounds, walls, type Corner } from "@/lib/scene/footprint";
import { gapsAround } from "@/lib/scene/gaps";
import {
  alongWall,
  edgeHandles,
  itemAxes,
  nearestWall,
  openingFromTemplate,
  resizeOpening,
  resizeToward,
  rotationStep,
  rotationToward,
  slideOpening,
  snapAngle,
  type Edge,
  type OpeningTemplate,
} from "@/lib/scene/manipulate";
import { onWall, openingProblem, wallInfos } from "@/lib/scene/openings";
import { quickFit } from "@/lib/scene/quickfit";
import { snapWithGuides, type Guide } from "@/lib/scene/snap";

import { ClearanceLayer } from "./ClearanceLayer";
import type { Action } from "@/lib/scene/store";
import type { Issue, Item, Opening, Scene } from "@/lib/scene/types";
import { formatLength, withUnit } from "@/lib/scene/units";
import { slotTagLines } from "@/lib/scene/slotReason";
import { wallLabel } from "@/lib/scene/wallLabel";

import { useCatalog } from "../catalog/useCatalog";
import { planFill } from "./colors";
import { useCleared } from "./useCleared";
import { FACING_SYMBOLS, PlanSymbol } from "./PlanSymbol";
import { OpeningToolbar } from "./OpeningToolbar";
import { OPENING_DRAG_TYPE, draggedTemplate } from "./OpeningPalette";
import { FURNITURE_DRAG_TYPE, draggedFurniture } from "../catalog/furnitureDrag";
import type { NewItem } from "./Library";
import { AccessZones, Ghosts, Obstacles, Openings, points } from "./PlanFeatures";

const PADDING_MM = 450;
/** Screen height the floating view dock takes at the plan's bottom edge. */
const DOCK_PX = 64;
const GRID_MM = 500;
const SNAP_GRID_MM = 50;
const SNAP_PIXELS = 8;
/** A press must travel this far before it moves anything, so a click only selects. */
const DRAG_PIXELS = 4;
/** How far from a wall (in screen pixels) a dragged door or window still finds it. */
const WALL_REACH_PIXELS = 40;

type Props = {
  scene: Scene;
  /** Scene the view is framed on; held still during a drag so the plan doesn't rescale. */
  frameScene: Scene;
  selectedId: string | null;
  conflictIds: Set<string>;
  /** Problem areas from the current report; empty while a check is pending. */
  conflicts: Issue[];
  snap: boolean;
  /** Shade the floor by how much free width there is. */
  clearance?: boolean;
  dispatch: Dispatch<Action>;
  onSelect: (id: string | null) => void;
  /** Obstacles are edited on the Room tab. */
  onShowRoom: () => void;
  /** Previewing: items can be selected but nothing can be changed. */
  readOnly?: boolean;
  /** Where changed items were before, drawn faintly. */
  ghosts?: Ghost[];
  /** A door or window chosen in the palette, waiting for a click on a wall. */
  placing?: OpeningTemplate | null;
  onPlaced?: () => void;
  /** Whether a door or window's editor is open on the plan. */
  onOpeningEditor?: (open: boolean) => void;
  /** A piece dragged from the furniture lists, dropped at a point on the plan. */
  onDropItem?: (item: NewItem, at: { x_mm: number; y_mm: number }) => void;
};

type Pan = {
  pointerId: number;
  startClient: Corner;
  /** Millimetres per screen pixel when the pan began. */
  scale: number;
  last: Corner;
  moving: boolean;
};

const ZOOM_STEP = 1.25;

type Drag = {
  id: string;
  pointerId: number;
  startClient: Corner;
  offset: Corner;
  moving: boolean;
  mode: "move" | "rotate" | "resize";
  edge?: Edge;
  /** The item when the drag began: rotation turns about its centre, resizing keeps its far edge. */
  origin: Item;
};

type OpeningDrag = {
  id: string;
  pointerId: number;
  startClient: Corner;
  moving: boolean;
  mode: "slide" | "near" | "far";
  /** Where along the opening it was grabbed, in mm from its near end. */
  grab: number;
  candidate: Opening | null;
};

export function PlanView(props: Props) {
  const { scene, frameScene, selectedId, conflictIds, conflicts, snap, dispatch, onSelect } = props;
  const cleared = useCleared(conflictIds);
  const { catalog } = useCatalog();
  const letters = wallInfos(scene.room).map((wall) => wall.letter);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const openingDrag = useRef<OpeningDrag | null>(null);
  const pan = useRef<Pan | null>(null);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [panning, setPanning] = useState(false);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [liveId, setLiveId] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [angle, setAngle] = useState<number | null>(null);
  const [selectedOpening, setSelectedOpening] = useState<string | null>(null);
  const [openingIssue, setOpeningIssue] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Doors and windows dropped from the palette keep a "typical size" note until changed. */
  const [typical, setTypical] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ opening: Opening; problem: string | null } | null>(null);
  /** A dragged piece, where it would stand if dropped now, and what the quick check says. */
  const [incoming, setIncoming] = useState<{ item: Item; outside: boolean; overlaps: number } | null>(null);
  const [openingMoving, setOpeningMoving] = useState(false);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Frame the room, widened to include anything that was left outside it.
  const room = roomBounds(frameScene.room);
  const framed = [...frameScene.items, ...frameScene.obstacles].map(itemBounds).reduce(
    (box, b) => ({
      minX: Math.min(box.minX, b.minX),
      minY: Math.min(box.minY, b.minY),
      maxX: Math.max(box.maxX, b.maxX),
      maxY: Math.max(box.maxY, b.maxY),
    }),
    room,
  );
  const padded = {
    x: framed.minX - PADDING_MM,
    y: framed.minY - PADDING_MM,
    width: framed.maxX - framed.minX + PADDING_MM * 2,
    height: framed.maxY - framed.minY + PADDING_MM * 2,
  };
  // The view dock and zoom float over the plan's bottom edge: keep that strip clear
  // of the room by framing it into the space above, matched to the plan's shape.
  const clearBelow = props.readOnly || size.height < DOCK_PX * 4 ? 0 : DOCK_PX;
  const fitPx = Math.max(padded.width / (size.width || 1), padded.height / Math.max(1, size.height - clearBelow));
  const frame: Frame = clearBelow
    ? {
        x: padded.x + padded.width / 2 - (size.width * fitPx) / 2,
        y: padded.y + padded.height / 2 - ((size.height - clearBelow) * fitPx) / 2,
        width: size.width * fitPx,
        height: size.height * fitPx,
      }
    : padded;
  const view = viewOf(frame, camera);
  /** Millimetres per screen pixel; used to size text and handles consistently. */
  const px = Math.max(view.width / (size.width || 1), view.height / (size.height || 1));

  // The wheel listener lives outside React (it must not be passive), so it reads
  // the latest frame from here.
  const frameRef = useRef(frame);
  useEffect(() => {
    frameRef.current = frame;
  });

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const matrix = element.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const factor = Math.exp(-event.deltaY * 0.0015);
      setCamera((current) => zoomAbout(frameRef.current, current, factor, [point.x, point.y]));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor: number) =>
    setCamera((current) =>
      zoomAbout(frame, current, factor, [view.x + view.width / 2, view.y + view.height / 2]),
    );

  const toPlan = (clientX: number, clientY: number): Corner => {
    const matrix = svgRef.current!.getScreenCTM()!.inverse();
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix);
    return [point.x, point.y];
  };

  const capture = (pointerId: number) => svgRef.current?.setPointerCapture(pointerId);

  const startDrag = (
    event: React.PointerEvent,
    item: Item,
    mode: Drag["mode"] = "move",
    edge?: Edge,
  ) => {
    if (event.button !== 0 || drag.current || openingDrag.current) return;
    event.stopPropagation();
    // While placing a door or window, every click is an attempt to place it.
    if (props.placing) return placeAt(event);
    onSelect(item.id);
    setSelectedOpening(null);
    if (props.readOnly) return;
    if (item.locked) {
      setNotice(`${item.name} is locked in place. Unlock it to drag it.`);
      return;
    }
    const [x, y] = toPlan(event.clientX, event.clientY);
    drag.current = {
      id: item.id,
      pointerId: event.pointerId,
      startClient: [event.clientX, event.clientY],
      offset: [item.x_mm - x, item.y_mm - y],
      moving: false,
      mode,
      edge,
      origin: item,
    };
    capture(event.pointerId);
  };

  const startOpeningDrag = (event: React.PointerEvent, opening: Opening, mode: OpeningDrag["mode"]) => {
    if (event.button !== 0 || drag.current || openingDrag.current) return;
    event.stopPropagation();
    if (props.placing) return placeAt(event);
    setSelectedOpening(opening.id);
    setOpeningIssue(null);
    onSelect(null);
    if (props.readOnly) return;
    const wall = wallInfos(scene.room)[opening.wall_index]!;
    const { along } = alongWall(wall, toPlan(event.clientX, event.clientY));
    openingDrag.current = {
      id: opening.id,
      pointerId: event.pointerId,
      startClient: [event.clientX, event.clientY],
      moving: false,
      mode,
      grab: along - opening.offset_mm,
      candidate: null,
    };
    capture(event.pointerId);
  };

  const startPan = (event: React.PointerEvent) => {
    if (event.button !== 0 || drag.current || openingDrag.current) return;
    if (props.placing) return placeAt(event);
    pan.current = {
      pointerId: event.pointerId,
      startClient: [event.clientX, event.clientY],
      scale: px,
      last: [event.clientX, event.clientY],
      moving: false,
    };
    capture(event.pointerId);
  };

  const travelled = (start: Corner, event: React.PointerEvent) =>
    Math.hypot(event.clientX - start[0], event.clientY - start[1]);

  const movePan = (event: React.PointerEvent) => {
    const active = pan.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.moving) {
      if (travelled(active.startClient, event) < DRAG_PIXELS) return;
      active.moving = true;
      setPanning(true);
    }
    const dx = (active.last[0] - event.clientX) * active.scale;
    const dy = (active.last[1] - event.clientY) * active.scale;
    active.last = [event.clientX, event.clientY];
    setCamera((current) => panBy(frame, current, dx, dy));
  };

  /** Where a template would land for a pointer position, and whether it may. */
  const templateAt = (template: OpeningTemplate, clientX: number, clientY: number) => {
    const point = toPlan(clientX, clientY);
    const wall = nearestWall(scene.room, point, WALL_REACH_PIXELS * px);
    if (!wall) return null;
    const opening = openingFromTemplate(template, scene.room, wall, alongWall(wall, point).along);
    return { opening, problem: openingProblem(scene.room, opening) };
  };

  const placeOpening = (found: { opening: Opening; problem: string | null } | null) => {
    setPreview(null);
    if (!found) {
      setNotice("Drop it on a wall.");
      return false;
    }
    if (found.problem) {
      setNotice(`It can’t go there: ${found.problem}`);
      return false;
    }
    dispatch({ type: "setOpenings", openings: [...scene.room.openings, found.opening] });
    setTypical((current) => new Set(current).add(found.opening.id));
    setSelectedOpening(found.opening.id);
    onSelect(null);
    return true;
  };

  const placeAt = (event: React.PointerEvent) => {
    if (!props.placing) return;
    if (placeOpening(templateAt(props.placing, event.clientX, event.clientY))) props.onPlaced?.();
  };

  const moveOpening = (event: React.PointerEvent) => {
    const active = openingDrag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.moving) {
      if (travelled(active.startClient, event) < DRAG_PIXELS) return;
      active.moving = true;
      setOpeningMoving(true);
      dispatch({ type: "gestureBegin" });
    }
    const opening = scene.room.openings.find((o) => o.id === active.id);
    if (!opening) return;
    const point = toPlan(event.clientX, event.clientY);
    const step = event.altKey || !snap ? 1 : 10;
    const candidate =
      active.mode === "slide"
        ? slideOpening(scene.room, opening, point, active.grab, step, WALL_REACH_PIXELS * px)
        : resizeOpening(scene.room, opening, active.mode, point, step);
    active.candidate = candidate;
    setOpeningIssue(openingProblem(scene.room, candidate));
    dispatch({
      type: "gestureOpenings",
      openings: scene.room.openings.map((o) => (o.id === candidate.id ? candidate : o)),
    });
  };

  const moveDrag = (event: React.PointerEvent) => {
    if (pan.current) return movePan(event);
    if (openingDrag.current) return moveOpening(event);
    if (props.placing) {
      setPreview(templateAt(props.placing, event.clientX, event.clientY));
      return;
    }
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.moving) {
      if (travelled(active.startClient, event) < (active.mode === "move" ? DRAG_PIXELS : 1)) return;
      active.moving = true;
      setLiveId(active.id);
      dispatch({ type: "gestureBegin" });
    }
    const item = scene.items.find((candidate) => candidate.id === active.id);
    if (!item) return;
    const pointer = toPlan(event.clientX, event.clientY);
    if (active.mode === "rotate") {
      const rotation_deg = snapAngle(
        rotationToward([active.origin.x_mm, active.origin.y_mm], pointer),
        rotationStep(event),
      );
      setAngle(rotation_deg);
      dispatch({ type: "gestureMove", id: active.id, patch: { rotation_deg } });
      return;
    }
    if (active.mode === "resize" && active.edge) {
      const step = event.altKey || !snap ? 1 : 10;
      const patch = resizeToward(active.origin, active.edge, pointer, step);
      const changed = patch.width_mm !== active.origin.width_mm || patch.depth_mm !== active.origin.depth_mm;
      dispatch({
        type: "gestureMove",
        id: active.id,
        // A size drawn by hand is not a measured one.
        patch: changed ? { ...patch, dimension_source: "unconfirmed" } : patch,
      });
      return;
    }
    const target: Corner = [pointer[0] + active.offset[0], pointer[1] + active.offset[1]];
    const free = !snap || event.altKey;
    if (free) {
      setGuides([]);
      dispatch({ type: "gestureMove", id: active.id, x_mm: Math.round(target[0]), y_mm: Math.round(target[1]) });
      return;
    }
    const snapped = snapWithGuides(scene, item, target[0], target[1], {
      gridMm: SNAP_GRID_MM,
      thresholdMm: SNAP_PIXELS * px,
    });
    setGuides(snapped.guides);
    dispatch({ type: "gestureMove", id: active.id, x_mm: snapped.x_mm, y_mm: snapped.y_mm });
  };

  const finishOpening = (active: OpeningDrag, cancelled: boolean) => {
    setOpeningMoving(false);
    if (!active.moving) return;
    const problem = active.candidate ? openingProblem(scene.room, active.candidate) : null;
    if (cancelled || problem) {
      dispatch({ type: "gestureCancel" });
      if (problem) setNotice(`Put back: ${problem}`);
    } else {
      dispatch({ type: "gestureEnd" });
      if (active.mode !== "slide") {
        setTypical((current) => {
          const next = new Set(current);
          next.delete(active.id);
          return next;
        });
      }
    }
    setOpeningIssue(null);
  };

  const endDrag = (event: React.PointerEvent, cancelled: boolean) => {
    const panned = pan.current;
    if (panned && event.pointerId === panned.pointerId) {
      pan.current = null;
      setPanning(false);
      // A press that never moved is a click on empty floor: clear the selection.
      if (!panned.moving && !cancelled) {
        onSelect(null);
        setSelectedOpening(null);
      }
      return;
    }
    const opening = openingDrag.current;
    if (opening && event.pointerId === opening.pointerId) {
      openingDrag.current = null;
      finishOpening(opening, cancelled);
      return;
    }
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    drag.current = null;
    setLiveId(null);
    setGuides([]);
    setAngle(null);
    if (active.moving) dispatch({ type: cancelled ? "gestureCancel" : "gestureEnd" });
  };

  const keyOnItem = (event: React.KeyboardEvent, item: Item) => {
    if (props.readOnly) {
      if (event.key === "Enter" || event.key === " ") {
        onSelect(item.id);
        event.preventDefault();
      }
      return;
    }
    const step = event.shiftKey ? 100 : event.altKey ? 1 : 10;
    const moves: Record<string, Corner> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move) {
      dispatch({
        type: "update",
        id: item.id,
        patch: { x_mm: item.x_mm + move[0], y_mm: item.y_mm + move[1] },
      });
    } else if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.metaKey) {
      const turn = event.shiftKey ? 270 : 90;
      dispatch({
        type: "update",
        id: item.id,
        patch: { rotation_deg: (item.rotation_deg + turn) % 360 },
      });
    } else if (event.key === "Delete" || event.key === "Backspace") {
      dispatch({ type: "remove", id: item.id });
      onSelect(null);
    } else if (event.key === "Enter" || event.key === " ") {
      onSelect(item.id);
    } else {
      return;
    }
    event.preventDefault();
  };

  const keyOnOpening = (event: React.KeyboardEvent, opening: Opening) => {
    if (props.readOnly) return;
    const step = event.shiftKey ? 100 : event.altKey ? 1 : 10;
    const wall = wallInfos(scene.room)[opening.wall_index]!;
    const sign = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (sign) {
      const offset_mm = Math.max(0, Math.min(Math.floor(wall.lengthMm - opening.width_mm), opening.offset_mm + sign * step));
      const moved = { ...opening, offset_mm };
      const problem = openingProblem(scene.room, moved);
      if (problem) setNotice(problem);
      else dispatch({ type: "setOpenings", openings: scene.room.openings.map((o) => (o.id === opening.id ? moved : o)) });
    } else if (event.key === "Delete" || event.key === "Backspace") {
      dispatch({ type: "setOpenings", openings: scene.room.openings.filter((o) => o.id !== opening.id) });
      setSelectedOpening(null);
    } else if (event.key === "Enter" || event.key === " ") {
      setSelectedOpening(opening.id);
    } else {
      return;
    }
    event.preventDefault();
  };

  const selected = scene.items.find((item) => item.id === selectedId);
  const gaps = selected ? gapsAround(scene, selected) : [];
  const unit = scene.display_unit;
  const live = liveId ? quickFit(scene, liveId) : null;
  const liveTrouble = live !== null && (live.outside || live.overlaps.length > 0);
  const overlapping = new Set(live?.overlaps ?? []);
  const shownOpening = scene.room.openings.find((o) => o.id === selectedOpening) ?? null;
  const openingEditorOpen = shownOpening !== null;
  const { onOpeningEditor } = props;
  useEffect(() => {
    onOpeningEditor?.(openingEditorOpen);
  }, [openingEditorOpen, onOpeningEditor]);
  const wallsInfo = wallInfos(scene.room);
  const editable = !props.readOnly;

  /** The dragged piece centred on the pointer, on the snap grid unless Alt is held. */
  const incomingAt = (spec: NewItem, event: React.DragEvent) => {
    const [x, y] = toPlan(event.clientX, event.clientY);
    const step = snap && !event.altKey ? SNAP_GRID_MM : 1;
    const item: Item = {
      ...spec,
      id: "incoming",
      x_mm: Math.round(x / step) * step,
      y_mm: Math.round(y / step) * step,
      rotation_deg: 0,
      elevation_mm: 0,
      locked: false,
      shopping: null,
    };
    const check = quickFit({ ...scene, items: [...scene.items, item] }, item.id);
    return { item, outside: check.outside, overlaps: check.overlaps.length };
  };

  const liveLabel = live && liveTrouble
    ? live.outside
      ? "Outside the room"
      : `Overlaps ${[...scene.items, ...scene.obstacles].filter((o) => overlapping.has(o.id)).map((o) => o.name).join(", ")}`
    : null;

  return (
    <div className="relative h-full w-full">
    <svg
      ref={svgRef}
      className={`plan h-full w-full touch-none select-none ${panning ? "cursor-grabbing" : ""} ${props.placing ? "cursor-crosshair" : ""}`}
      // dir is fixed: a mirrored floor plan would be a wrong floor plan.
      direction="ltr"
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      role="group"
      aria-label={
        props.readOnly
          ? "Floor plan preview of a suggested change. Editing is paused."
          : "Floor plan. Tab to a piece of furniture, arrow keys move it, R rotates it. Drag the round handle to turn it, the square handles to resize it."
      }
      onPointerDown={startPan}
      onPointerMove={moveDrag}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
      onPointerLeave={() => props.placing && setPreview(null)}
      onDragOver={(event) => {
        const spec = draggedFurniture.current;
        if (editable && props.onDropItem && spec && event.dataTransfer.types.includes(FURNITURE_DRAG_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setIncoming(incomingAt(spec, event));
          return;
        }
        if (!editable || !event.dataTransfer.types.includes(OPENING_DRAG_TYPE)) return;
        const template = draggedTemplate.current;
        if (!template) return;
        event.preventDefault();
        const found = templateAt(template, event.clientX, event.clientY);
        event.dataTransfer.dropEffect = found && !found.problem ? "copy" : "none";
        setPreview(found);
      }}
      onDragLeave={(event) => {
        setPreview(null);
        // Leaving for a child element of the plan isn't leaving the plan.
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setIncoming(null);
      }}
      onDrop={(event) => {
        const spec = draggedFurniture.current;
        if (editable && props.onDropItem && spec && event.dataTransfer.types.includes(FURNITURE_DRAG_TYPE)) {
          event.preventDefault();
          const { item } = incomingAt(spec, event);
          setIncoming(null);
          props.onDropItem(spec, { x_mm: item.x_mm, y_mm: item.y_mm });
          return;
        }
        const template = draggedTemplate.current;
        if (!editable || !template) return;
        event.preventDefault();
        placeOpening(templateAt(template, event.clientX, event.clientY));
      }}
      onKeyDown={(event) => {
        if (event.key === "+" || event.key === "=") return zoomBy(ZOOM_STEP);
        if (event.key === "-") return zoomBy(1 / ZOOM_STEP);
        if (event.key === "0") return setCamera(null);
        if (event.key !== "Escape") return;
        if (props.placing) {
          setPreview(null);
          props.onPlaced?.();
        } else if (drag.current?.moving || openingDrag.current?.moving) {
          dispatch({ type: "gestureCancel" });
        } else {
          onSelect(null);
          setSelectedOpening(null);
        }
        drag.current = null;
        openingDrag.current = null;
        setOpeningMoving(false);
        setLiveId(null);
        setGuides([]);
        setAngle(null);
      }}
    >
      <defs>
        <pattern id="grid" width={GRID_MM} height={GRID_MM} patternUnits="userSpaceOnUse">
          <path d={`M ${GRID_MM} 0 H 0 V ${GRID_MM}`} className="fill-none stroke-line" strokeWidth={1} />
        </pattern>
        <pattern
          id="hatch"
          width={px * 7}
          height={px * 7}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1={0} y1={0} x2={0} y2={px * 7} className="stroke-conflict" strokeWidth={2} />
        </pattern>
      </defs>

      <polygon
        data-testid="room-floor"
        points={points(scene.room.vertices.map((p) => [p.x_mm, p.y_mm]))}
        className="fill-sheet"
      />
      {props.clearance && <ClearanceLayer scene={scene} />}
      <polygon
        points={points(scene.room.vertices.map((p) => [p.x_mm, p.y_mm]))}
        fill="url(#grid)"
        className="stroke-ink"
        strokeWidth={4}
        strokeLinejoin="miter"
      />

      {walls(scene.room).map((wall, index) => {
        const x = (wall.a.x_mm + wall.b.x_mm) / 2 - wall.inward[0] * px * 18;
        const y = (wall.a.y_mm + wall.b.y_mm) / 2 - wall.inward[1] * px * 18;
        // Text runs along the wall, never upside down.
        let deg = (Math.atan2(wall.b.y_mm - wall.a.y_mm, wall.b.x_mm - wall.a.x_mm) * 180) / Math.PI;
        if (deg > 90) deg -= 180;
        if (deg <= -90) deg += 180;
        return (
          <text
            key={index}
            x={x}
            y={y}
            fontSize={px * 12}
            className="pointer-events-none fill-muted font-medium"
            textAnchor="middle"
            dominantBaseline="central"
            transform={Math.abs(deg) > 0.01 ? `rotate(${deg} ${x} ${y})` : undefined}
          >
            {wallLabel(letters[index]!, wall.lengthMm, unit, px)}
          </text>
        );
      })}

      {selected && <AccessZones item={selected} />}
      <Openings room={scene.room} conflictIds={conflictIds} />

      {/* Where a check failed, hatched under the furniture so names and sizes stay readable. */}
      <g className="pointer-events-none">
        {conflicts.flatMap((issue, issueIndex) =>
          issue.regions.map((region, index) => (
            <polygon
              key={`${issueIndex}-${index}`}
              data-testid="conflict-region"
              points={region.map((p) => `${p.x_mm},${p.y_mm}`).join(" ")}
              fill="url(#hatch)"
              className="stroke-conflict"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
          )),
        )}
      </g>

      {/* Doors and windows can be grabbed and slid along their wall. */}
      <g data-testid="opening-handles">
        {scene.room.openings.map((opening) => (
          <OpeningHit key={opening.id} opening={opening} room={scene.room} px={px} editable={editable}
            selected={opening.id === selectedOpening}
            invalid={opening.id === selectedOpening && openingIssue !== null}
            onGrab={startOpeningDrag}
            onFocus={() => setSelectedOpening(opening.id)}
            onKey={keyOnOpening} />
        ))}
        {preview && (() => {
          const wall = wallsInfo[preview.opening.wall_index];
          if (!wall) return null;
          const a = onWall(wall, preview.opening.offset_mm);
          const b = onWall(wall, preview.opening.offset_mm + preview.opening.width_mm);
          return (
            <g className="pointer-events-none" data-testid="opening-preview" data-valid={!preview.problem}>
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
                className={preview.problem ? "stroke-conflict" : "stroke-accent"}
                strokeWidth={8} strokeLinecap="round" opacity={0.75} />
            </g>
          );
        })()}
      </g>

      {/* Rugs first, so everything standing on them is drawn above. */}
      {[...scene.items].sort((a, b) => Number(b.kind === "rug") - Number(a.kind === "rug")).map((item) => {
        const corners = footprint(item);
        const box = itemBounds(item);
        const isLive = item.id === liveId;
        // While dragging, the dragged piece shows the quick check; the rest keep the last report.
        const conflicted = isLive ? liveTrouble : overlapping.has(item.id) || conflictIds.has(item.id);
        const isSelected = item.id === selectedId;
        const dimensions = `${formatLength(item.width_mm, unit)} × ${formatLength(item.depth_mm, unit)}`;
        const roomForText = (box.maxX - box.minX) / px > 64 && (box.maxY - box.minY) / px > 34;
        // A short line just inside the front edge shows which way the item faces.
        const inset = (a: Corner, b: Corner, t: number): Corner => [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
        ];
        const [c0, c1, c2, c3] = corners as [Corner, Corner, Corner, Corner];
        const frontA = inset(inset(c3, c0, 0.1), inset(c2, c1, 0.1), 0.2);
        const frontB = inset(inset(c3, c0, 0.1), inset(c2, c1, 0.1), 0.8);

        return (
          <g
            key={item.id}
            className={`plan-item ${item.locked ? "cursor-not-allowed" : ""}`}
            tabIndex={0}
            role="button"
            aria-pressed={isSelected}
            aria-label={`${item.name} ${dimensions} ${unit}${item.locked ? ", locked" : ""}${conflicted ? ", in conflict" : ""}`}
            data-testid="plan-item"
            data-item-name={item.name}
            data-conflict={conflicted}
            data-locked={item.locked}
            onPointerDown={(event) => startDrag(event, item)}
            onFocus={() => onSelect(item.id)}
            onKeyDown={(event) => keyOnItem(event, item)}
          >
            <polygon
              className={`plan-item-outline ${
                conflicted ? "stroke-conflict" : isSelected ? "stroke-accent" : "stroke-ink"
              }`}
              points={points(corners)}
              fill={planFill(item, catalog)}
              fillOpacity={isLive ? 0.8 : 0.92}
              strokeWidth={isSelected ? 3 : conflicted ? 2.5 : 1.25}
              strokeDasharray={item.dimension_source === "unconfirmed" ? "6 4" : undefined}
            />
            <g className="pointer-events-none"
              transform={`translate(${item.x_mm} ${item.y_mm}) rotate(${item.rotation_deg})`}>
              <PlanSymbol kind={item.kind} width={item.width_mm} depth={item.depth_mm} line={1} />
            </g>
            {!FACING_SYMBOLS.has(item.kind) && (
              <line
                x1={frontA[0]}
                y1={frontA[1]}
                x2={frontB[0]}
                y2={frontB[1]}
                className="stroke-ink/35"
                strokeWidth={2}
              />
            )}
            {roomForText && (
              <text
                className="pointer-events-none fill-ink"
                // A halo of the piece's own colour keeps the name readable over its symbol.
                stroke={planFill(item, catalog)}
                strokeWidth={px * 3.5}
                strokeLinejoin="round"
                paintOrder="stroke"
                textAnchor="middle"
                x={item.x_mm}
                y={item.y_mm - px * 3}
                fontSize={px * 12}
              >
                <tspan className="font-semibold">
                  {(box.maxX - box.minX) / px > item.name.length * 7 ? item.name : ""}
                </tspan>
                {/* Keeps the name and size apart when read as text. */}
                {" "}
                <tspan x={item.x_mm} dy={px * 15} className="fill-muted" fontSize={px * 11}>
                  {dimensions}
                </tspan>
              </text>
            )}
          </g>
        );
      })}

      {props.ghosts && <Ghosts ghosts={props.ghosts} px={px} />}

      <Obstacles obstacles={scene.obstacles} conflictIds={conflictIds} px={px}
        onShowRoom={props.onShowRoom} />

      {/* Each conflicted piece carries a tag: its name and the measured reason, kept inside the room. */}
      <g className="pointer-events-none">
        {scene.items.map((item) => {
          if (item.id === liveId) return null;
          const lines = slotTagLines(item.name,
            conflicts.filter((issue) => issue.item_ids.includes(item.id)).map((issue) => issue.message));
          if (!lines) return null;
          const font = px * 12;
          const width = Math.max(...lines.map((line) => line.length)) * font * 0.58 + px * 16;
          const height = font * 2.9;
          const inset = px * 6;
          const left = Math.min(Math.max(item.x_mm - width / 2, room.minX + inset), room.maxX - width - inset);
          const top = Math.min(Math.max(item.y_mm - height / 2, room.minY + inset), room.maxY - height - inset);
          return (
            <g key={item.id} data-testid="slot-tag" transform={`translate(${left} ${top})`}>
              <rect width={width} height={height} rx={px * 4} className="fill-band" />
              {lines.map((line, index) => (
                <text key={index} x={width / 2} y={font * (1.05 + index * 1.15)} fontSize={font}
                  textAnchor="middle" dominantBaseline="central"
                  className={index ? "fill-band-text" : "fill-band-text font-semibold"}>
                  {line}
                </text>
              ))}
            </g>
          );
        })}
      </g>

      {/* A fix lands: the piece's tag turns to a green "Fits" for a moment, then fades. */}
      <g className="pointer-events-none">
        {cleared.map((id) => {
          const item = scene.items.find((each) => each.id === id);
          if (!item || item.id === liveId) return null;
          const font = px * 12;
          const width = font * 4.2;
          const height = font * 1.9;
          return (
            <g key={id} data-testid="fits-tag" transform={`translate(${item.x_mm - width / 2} ${item.y_mm - height / 2})`}>
              <g className="motion-safe:animate-fits">
                <rect width={width} height={height} rx={px * 4} className="fill-valid-wash stroke-valid" strokeWidth={1} />
                <path d={`M ${font * 0.75} ${height / 2} l ${font * 0.3} ${font * 0.3} l ${font * 0.55} ${-font * 0.6}`}
                  className="fill-none stroke-valid" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
                <text x={font * 1.95} y={height / 2} fontSize={font} dominantBaseline="central"
                  className="fill-valid font-semibold">Fits</text>
              </g>
            </g>
          );
        })}
      </g>

      {selected && editable && (
        selected.locked ? (
          <LockBadge item={selected} px={px}
            onUnlock={() => dispatch({ type: "update", id: selected.id, patch: { locked: false } })} />
        ) : (
          <ItemHandles item={selected} px={px} angle={angle}
            onRotate={(event) => startDrag(event, selected, "rotate")}
            onResize={(event, edge) => startDrag(event, selected, "resize", edge)} />
        )
      )}

      <g className="pointer-events-none">
        {guides.map((guide, index) => (
          <line key={index} data-testid="snap-guide"
            x1={guide.axis === "x" ? guide.at : guide.from}
            y1={guide.axis === "x" ? guide.from : guide.at}
            x2={guide.axis === "x" ? guide.at : guide.to}
            y2={guide.axis === "x" ? guide.to : guide.at}
            className="stroke-wood" strokeWidth={1.25} strokeDasharray="6 4" />
        ))}
        {gaps.map((gap) => {
          const x = (gap.from[0] + gap.to[0]) / 2;
          const y = (gap.from[1] + gap.to[1]) / 2;
          const label = withUnit(gap.distanceMm, unit);
          const width = px * (label.length * 7 + 10);
          return (
            <g key={gap.side} data-testid={`gap-${gap.side}`}>
              <line
                x1={gap.from[0]}
                y1={gap.from[1]}
                x2={gap.to[0]}
                y2={gap.to[1]}
                className="stroke-accent"
                strokeWidth={1.25}
                strokeDasharray="4 3"
              />
              <rect
                x={x - width / 2}
                y={y - px * 9}
                width={width}
                height={px * 18}
                rx={px * 4}
                className="fill-sheet stroke-accent"
                strokeWidth={1}
              />
              <text
                x={x}
                y={y}
                fontSize={px * 11}
                textAnchor="middle"
                dominantBaseline="central"
                className="fill-accent font-semibold"
              >
                {label}
              </text>
            </g>
          );
        })}
      </g>
      {/* Above everything: where a dragged piece would stand. */}
      {incoming && (() => {
        const box = itemBounds(incoming.item);
        const trouble = incoming.outside || incoming.overlaps > 0;
        return (
          <g className="pointer-events-none" data-testid="furniture-preview" data-valid={!trouble}>
            <polygon points={points(footprint(incoming.item))}
              className={trouble ? "fill-conflict-wash stroke-conflict" : "fill-accent-wash stroke-accent"}
              strokeWidth={2} strokeDasharray="6 4" opacity={0.92} />
            <text x={(box.minX + box.maxX) / 2} y={(box.minY + box.maxY) / 2} textAnchor="middle"
              dominantBaseline="middle" fontSize={12 * px} className="fill-ink font-semibold">
              {incoming.outside ? "Outside the room" : incoming.overlaps > 0 ? "Overlaps" : incoming.item.name}
            </text>
          </g>
        );
      })()}
    </svg>
    {(liveLabel || notice || props.placing) && (
      <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
        <p role="status" data-testid="plan-notice"
          className={`rounded-full px-3 py-1 text-xs font-medium shadow-float ${liveLabel ? "bg-conflict-wash text-conflict" : "bg-sheet text-ink"}`}>
          {liveLabel ?? notice ?? "Click a wall to place it. Esc cancels."}
        </p>
      </div>
    )}
    {shownOpening && editable && !openingMoving && (
      <OpeningToolbar
        opening={shownOpening}
        room={scene.room}
        unit={unit}
        typical={typical.has(shownOpening.id)}
        onChange={(next) => {
          const problem = openingProblem(scene.room, next);
          if (problem) return setNotice(problem);
          if (next.width_mm !== shownOpening.width_mm || next.height_mm !== shownOpening.height_mm) {
            setTypical((current) => {
              const rest = new Set(current);
              rest.delete(next.id);
              return rest;
            });
          }
          dispatch({ type: "setOpenings", openings: scene.room.openings.map((o) => (o.id === next.id ? next : o)) });
        }}
        onRemove={() => {
          dispatch({ type: "setOpenings", openings: scene.room.openings.filter((o) => o.id !== shownOpening.id) });
          setSelectedOpening(null);
        }}
        onClose={() => setSelectedOpening(null)}
      />
    )}
    <div className="absolute bottom-3 left-3 flex items-center gap-0.5 rounded-sm border border-line bg-sheet p-0.5 shadow-float"
      role="group" aria-label="Plan zoom">
      <button type="button" className="btn btn-quiet btn-icon min-h-8" aria-label="Zoom out"
        disabled={camera === null} onClick={() => zoomBy(1 / ZOOM_STEP)}>
        <MinusIcon />
      </button>
      <span className="min-w-11 text-center text-xs text-muted" aria-live="polite">
        {Math.round((camera?.zoom ?? 1) * 100)}%
      </span>
      <button type="button" className="btn btn-quiet btn-icon min-h-8" aria-label="Zoom in"
        disabled={(camera?.zoom ?? 1) >= 8} onClick={() => zoomBy(ZOOM_STEP)}>
        <PlusIcon />
      </button>
      <button type="button" className="btn btn-quiet btn-icon min-h-8" aria-label="Fit room to view"
        title="Fit room to view (0)" disabled={camera === null} onClick={() => setCamera(null)}>
        <FitIcon />
      </button>
    </div>
    </div>
  );
}

/** The rotation handle in front of the selected item, and a resize handle on each edge. */
function ItemHandles({
  item,
  px,
  angle,
  onRotate,
  onResize,
}: {
  item: Item;
  px: number;
  angle: number | null;
  onRotate: (event: React.PointerEvent) => void;
  onResize: (event: React.PointerEvent, edge: Edge) => void;
}) {
  const { ux, uy } = itemAxes(item.rotation_deg);
  const reach = item.depth_mm / 2 + px * 30;
  const knob: Corner = [item.x_mm + uy[0] * reach, item.y_mm + uy[1] * reach];
  const front: Corner = [item.x_mm + uy[0] * (item.depth_mm / 2), item.y_mm + uy[1] * (item.depth_mm / 2)];
  const handles = edgeHandles(item);
  const size = px * 9;
  return (
    <g data-testid="item-handles">
      <line x1={front[0]} y1={front[1]} x2={knob[0]} y2={knob[1]} className="pointer-events-none stroke-accent"
        strokeWidth={1.5} />
      <circle cx={knob[0]} cy={knob[1]} r={px * 8} data-testid="rotate-handle" role="presentation"
        className="cursor-grab fill-sheet stroke-accent" strokeWidth={2.5}
        onPointerDown={onRotate}>
        <title>Drag to turn. Snaps to 15°; Shift 45°, Ctrl 90°, Alt free.</title>
      </circle>
      <path
        className="pointer-events-none fill-none stroke-accent"
        strokeWidth={1.5}
        d={`M ${knob[0] - ux[0] * px * 3.5 - uy[0] * px * 3} ${knob[1] - ux[1] * px * 3.5 - uy[1] * px * 3} A ${px * 4} ${px * 4} 0 1 1 ${knob[0] + ux[0] * px * 3.5 - uy[0] * px * 3} ${knob[1] + ux[1] * px * 3.5 - uy[1] * px * 3}`}
      />
      {angle !== null && (
        <g className="pointer-events-none">
          <rect x={knob[0] + px * 12} y={knob[1] - px * 10} width={px * 40} height={px * 20} rx={px * 4}
            className="fill-ink" />
          <text x={knob[0] + px * 32} y={knob[1]} fontSize={px * 11} textAnchor="middle"
            dominantBaseline="central" className="fill-sheet font-semibold" data-testid="rotate-readout">
            {angle}°
          </text>
        </g>
      )}
      {(Object.entries(handles) as [Edge, Corner][]).map(([edge, [x, y]]) => {
        const axis = edge === "left" || edge === "right" ? ux : uy;
        const cursor = Math.abs(axis[0]) > Math.abs(axis[1]) ? "cursor-ew-resize" : "cursor-ns-resize";
        return (
          <rect key={edge} x={x - size / 2} y={y - size / 2} width={size} height={size} rx={px * 2}
            transform={`rotate(${item.rotation_deg} ${x} ${y})`}
            data-testid={`resize-${edge}`} className={`${cursor} fill-sheet stroke-accent`} strokeWidth={2}
            onPointerDown={(event) => onResize(event, edge)}>
            <title>Drag to resize. Alt skips rounding.</title>
          </rect>
        );
      })}
    </g>
  );
}

function LockBadge({ item, px, onUnlock }: { item: Item; px: number; onUnlock: () => void }) {
  const box = itemBounds(item);
  const x = box.maxX + px * 4;
  const y = box.minY - px * 4;
  const s = px;
  return (
    <g data-testid="lock-badge" className="cursor-pointer" role="button"
      aria-label={`Unlock ${item.name}`}
      onPointerDown={(event) => {
        event.stopPropagation();
        onUnlock();
      }}>
      <title>Locked in place. Click to unlock.</title>
      <circle cx={x} cy={y} r={s * 11} className="fill-ink" />
      <rect x={x - s * 4.5} y={y - s * 1} width={s * 9} height={s * 7} rx={s * 1.5} className="fill-sheet" />
      <path d={`M ${x - s * 3} ${y - s} V ${y - s * 3.5} A ${s * 3} ${s * 3} 0 0 1 ${x + s * 3} ${y - s * 3.5} V ${y - s}`}
        className="fill-none stroke-sheet" strokeWidth={1.75} />
    </g>
  );
}

/** The grab area of a door or window, and its end handles once selected. */
function OpeningHit({
  opening,
  room,
  px,
  editable,
  selected,
  invalid,
  onGrab,
  onFocus,
  onKey,
}: {
  opening: Opening;
  room: Scene["room"];
  px: number;
  editable: boolean;
  selected: boolean;
  invalid: boolean;
  onGrab: (event: React.PointerEvent, opening: Opening, mode: "slide" | "near" | "far") => void;
  onFocus: () => void;
  onKey: (event: React.KeyboardEvent, opening: Opening) => void;
}) {
  const wall = wallInfos(room)[opening.wall_index];
  if (!wall) return null;
  const a = onWall(wall, opening.offset_mm);
  const b = onWall(wall, opening.offset_mm + opening.width_mm);
  return (
    <g>
      <line
        x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        data-testid="opening-hit"
        data-name={opening.name}
        data-wall={wall.letter}
        data-offset={opening.offset_mm}
        data-width={opening.width_mm}
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-label={`${opening.name} on wall ${wall.letter}. Drag or use arrow keys to slide it along the wall.`}
        className={`outline-none ${editable ? "cursor-grab" : "cursor-pointer"} ${selected ? (invalid ? "stroke-conflict/40" : "stroke-accent/30") : "stroke-transparent hover:stroke-accent/20"}`}
        strokeWidth={16}
        strokeLinecap="round"
        onPointerDown={(event) => onGrab(event, opening, "slide")}
        onFocus={onFocus}
        onKeyDown={(event) => onKey(event, opening)}
      />
      {selected && editable && (
        <>
          <circle cx={a[0]} cy={a[1]} r={px * 6} data-testid="opening-end-near"
            className={`cursor-ew-resize ${invalid ? "fill-conflict" : "fill-accent"} stroke-sheet`}
            strokeWidth={2} onPointerDown={(event) => onGrab(event, opening, "near")} />
          <circle cx={b[0]} cy={b[1]} r={px * 6} data-testid="opening-end-far"
            className={`cursor-ew-resize ${invalid ? "fill-conflict" : "fill-accent"} stroke-sheet`}
            strokeWidth={2} onPointerDown={(event) => onGrab(event, opening, "far")} />
        </>
      )}
    </g>
  );
}
