"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";

import { FitIcon, MinusIcon, PlusIcon } from "@/components/icons";
import type { Ghost } from "@/features/proposals/describe";
import { panBy, viewOf, zoomAbout, type Camera, type Frame } from "@/lib/scene/camera";

import { footprint, itemBounds, roomBounds, walls, type Corner } from "@/lib/scene/footprint";
import { gapsAround } from "@/lib/scene/gaps";
import { wallInfos } from "@/lib/scene/openings";
import { snapPosition } from "@/lib/scene/snap";

import { ClearanceLayer } from "./ClearanceLayer";
import type { Action } from "@/lib/scene/store";
import type { Issue, Item, Scene } from "@/lib/scene/types";
import { formatLength, withUnit } from "@/lib/scene/units";

import { useCatalog } from "../catalog/useCatalog";
import { planFill } from "./colors";
import { AccessZones, Ghosts, Obstacles, Openings, points } from "./PlanFeatures";

const PADDING_MM = 450;
const GRID_MM = 500;
const SNAP_GRID_MM = 50;
const SNAP_PIXELS = 8;
/** A press must travel this far before it moves anything, so a click only selects. */
const DRAG_PIXELS = 4;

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
  /** Doors, windows and obstacles are edited on the Room tab. */
  onShowRoom: () => void;
  /** Previewing: items can be selected but nothing can be changed. */
  readOnly?: boolean;
  /** Where changed items were before, drawn faintly. */
  ghosts?: Ghost[];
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
};

export function PlanView(props: Props) {
  const { scene, frameScene, selectedId, conflictIds, conflicts, snap, dispatch, onSelect } = props;
  const { catalog } = useCatalog();
  const letters = wallInfos(scene.room).map((wall) => wall.letter);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const pan = useRef<Pan | null>(null);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [panning, setPanning] = useState(false);
  const [size, setSize] = useState({ width: 800, height: 600 });

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
  const frame: Frame = {
    x: framed.minX - PADDING_MM,
    y: framed.minY - PADDING_MM,
    width: framed.maxX - framed.minX + PADDING_MM * 2,
    height: framed.maxY - framed.minY + PADDING_MM * 2,
  };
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

  const startDrag = (event: React.PointerEvent, item: Item) => {
    if (event.button !== 0 || drag.current) return;
    event.stopPropagation();
    onSelect(item.id);
    if (props.readOnly) return;
    const [x, y] = toPlan(event.clientX, event.clientY);
    drag.current = {
      id: item.id,
      pointerId: event.pointerId,
      startClient: [event.clientX, event.clientY],
      offset: [item.x_mm - x, item.y_mm - y],
      moving: false,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const startPan = (event: React.PointerEvent) => {
    if (event.button !== 0 || drag.current) return;
    pan.current = {
      pointerId: event.pointerId,
      startClient: [event.clientX, event.clientY],
      scale: px,
      last: [event.clientX, event.clientY],
      moving: false,
    };
    svgRef.current?.setPointerCapture(event.pointerId);
  };

  const movePan = (event: React.PointerEvent) => {
    const active = pan.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.moving) {
      const travelled = Math.hypot(
        event.clientX - active.startClient[0],
        event.clientY - active.startClient[1],
      );
      if (travelled < DRAG_PIXELS) return;
      active.moving = true;
      setPanning(true);
    }
    const dx = (active.last[0] - event.clientX) * active.scale;
    const dy = (active.last[1] - event.clientY) * active.scale;
    active.last = [event.clientX, event.clientY];
    setCamera((current) => panBy(frame, current, dx, dy));
  };

  const moveDrag = (event: React.PointerEvent) => {
    if (pan.current) return movePan(event);
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!active.moving) {
      const travelled = Math.hypot(
        event.clientX - active.startClient[0],
        event.clientY - active.startClient[1],
      );
      if (travelled < DRAG_PIXELS) return;
      active.moving = true;
      dispatch({ type: "gestureBegin" });
    }
    const item = scene.items.find((candidate) => candidate.id === active.id);
    if (!item) return;
    const [x, y] = toPlan(event.clientX, event.clientY);
    const target: Corner = [x + active.offset[0], y + active.offset[1]];
    const free = !snap || event.altKey;
    const position = free
      ? { x_mm: Math.round(target[0]), y_mm: Math.round(target[1]) }
      : snapPosition(scene, item, target[0], target[1], {
          gridMm: SNAP_GRID_MM,
          thresholdMm: SNAP_PIXELS * px,
        });
    dispatch({ type: "gestureMove", id: active.id, ...position });
  };

  const endDrag = (event: React.PointerEvent, cancelled: boolean) => {
    const panned = pan.current;
    if (panned && event.pointerId === panned.pointerId) {
      pan.current = null;
      setPanning(false);
      // A press that never moved is a click on empty floor: clear the selection.
      if (!panned.moving && !cancelled) onSelect(null);
      return;
    }
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    drag.current = null;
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

  const selected = scene.items.find((item) => item.id === selectedId);
  const gaps = selected ? gapsAround(scene, selected) : [];
  const unit = scene.display_unit;

  return (
    <div className="relative h-full w-full">
    <svg
      ref={svgRef}
      className={`plan h-full w-full touch-none select-none ${panning ? "cursor-grabbing" : ""}`}
      // dir is fixed: a mirrored floor plan would be a wrong floor plan.
      direction="ltr"
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      role="group"
      aria-label={
        props.readOnly
          ? "Floor plan preview of a suggested change. Editing is paused."
          : "Floor plan. Tab to a piece of furniture, arrow keys move it, R rotates it."
      }
      onPointerDown={startPan}
      onPointerMove={moveDrag}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
      onKeyDown={(event) => {
        if (event.key === "+" || event.key === "=") return zoomBy(ZOOM_STEP);
        if (event.key === "-") return zoomBy(1 / ZOOM_STEP);
        if (event.key === "0") return setCamera(null);
        if (event.key !== "Escape") return;
        if (drag.current?.moving) dispatch({ type: "gestureCancel" });
        else onSelect(null);
        drag.current = null;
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
        const vertical = wall.a.x_mm === wall.b.x_mm;
        return (
          <text
            key={index}
            x={x}
            y={y}
            fontSize={px * 12}
            className="pointer-events-none fill-muted font-medium"
            textAnchor="middle"
            dominantBaseline="central"
            transform={vertical ? `rotate(-90 ${x} ${y})` : undefined}
          >
            {letters[index]} · {withUnit(wall.lengthMm, unit)}
          </text>
        );
      })}

      {selected && <AccessZones item={selected} />}
      <Openings room={scene.room} conflictIds={conflictIds} />

      {/* Rugs first, so everything standing on them is drawn above. */}
      {[...scene.items].sort((a, b) => Number(b.kind === "rug") - Number(a.kind === "rug")).map((item) => {
        const corners = footprint(item);
        const box = itemBounds(item);
        const conflicted = conflictIds.has(item.id);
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
            className="plan-item"
            tabIndex={0}
            role="button"
            aria-pressed={isSelected}
            aria-label={`${item.name}, ${dimensions} ${unit}${conflicted ? ", in conflict" : ""}`}
            data-testid="plan-item"
            data-item-name={item.name}
            data-conflict={conflicted}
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
              fillOpacity={0.92}
              strokeWidth={isSelected ? 3 : conflicted ? 2.5 : 1.25}
              strokeDasharray={item.dimension_source === "unconfirmed" ? "6 4" : undefined}
            />
            <line
              x1={frontA[0]}
              y1={frontA[1]}
              x2={frontB[0]}
              y2={frontB[1]}
              className="stroke-ink/35"
              strokeWidth={2}
            />
            {roomForText && (
              <text
                className="pointer-events-none fill-ink"
                textAnchor="middle"
                x={item.x_mm}
                y={item.y_mm - px * 3}
                fontSize={px * 12}
              >
                <tspan className="font-semibold">
                  {(box.maxX - box.minX) / px > item.name.length * 7 ? item.name : ""}
                </tspan>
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
            />
          )),
        )}
        {gaps.map((gap) => {
          const x = (gap.from[0] + gap.to[0]) / 2;
          const y = (gap.from[1] + gap.to[1]) / 2;
          const label = formatLength(gap.distanceMm, unit);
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
    </svg>
    <div className="absolute bottom-3 left-3 flex items-center gap-0.5 rounded-lg border border-line bg-sheet p-0.5 shadow-float"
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
