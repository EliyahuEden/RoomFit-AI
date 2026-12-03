"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CloseIcon, NicheIcon, PencilIcon, RedoIcon, UndoIcon, WallsIcon } from "@/components/icons";

import { footprint, roomBounds, type Corner } from "@/lib/scene/footprint";
import { alongWall } from "@/lib/scene/manipulate";
import { wallInfos } from "@/lib/scene/openings";
import {
  addNiche,
  checkRoom,
  deleteCorner,
  insertCorner,
  moveCorner,
  moveWall,
  outlineProblem,
  setWallLength,
  type RoomEditResult,
} from "@/lib/scene/roomEdit";
import { LIMITS, type DisplayUnit, type Scene } from "@/lib/scene/types";
import { formatLength, parseLengthInRange, withUnit } from "@/lib/scene/units";
import { wallLabel } from "@/lib/scene/wallLabel";

type Tool = "edit" | "niche" | "draw";
type Selection = { kind: "wall" | "corner"; index: number } | null;
type Drag =
  | { kind: "corner"; index: number; base: Scene; pointerId: number }
  | { kind: "wall"; index: number; base: Scene; start: Corner; pointerId: number };

type Props = {
  scene: Scene;
  unit: DisplayUnit;
  /** Every edit, as it is made (for a live 3D preview or a form). */
  onDraft?: (result: RoomEditResult) => void;
  /** Shown as Done and Cancel buttons when given (the studio's "Edit walls"). */
  onDone?: (scene: Scene) => void;
  onCancel?: () => void;
  /**
   * Where to show the walls list (area, perimeter, an exact length per wall):
   * a drawer beside the canvas. Without one the list isn't shown.
   */
  panel?: HTMLElement | null;
  /** Keep the notices clear of controls along the canvas's bottom edge. */
  bottomInset?: boolean;
};

const GRID_MM = 10;
const SNAP_PX = 8;
const NICHE_DEFAULT = { width: 800, depth: 600 };
const snapTo = (v: number, step: number) => Math.round(v / step) * step;
const noSubmit = (event: React.KeyboardEvent) => {
  if (event.key === "Enter") event.preventDefault();
};

/**
 * Draw and reshape a room with the pointer: drag walls and corners, double-click
 * a wall to add a corner, cut niches, type exact lengths, or draw a new outline.
 * It keeps its own undo history; the result is handed over in one step.
 */
export function RoomBuilder({ scene: initial, unit, onDraft, onDone, onCancel, panel, bottomInset }: Props) {
  const [history, setHistory] = useState<{ list: Scene[]; at: number }>({ list: [initial], at: 0 });
  const committed = history.list[history.at]!;
  const [live, setLive] = useState<RoomEditResult | null>(null);
  const shown = live?.scene ?? committed;
  const [tool, setTool] = useState<Tool>("edit");
  const [selection, setSelection] = useState<Selection>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [niche, setNiche] = useState({ width: String(NICHE_DEFAULT.width / 10), depth: String(NICHE_DEFAULT.depth / 10), inward: false });
  const [drawn, setDrawn] = useState<Corner[]>([]);
  const [hover, setHover] = useState<Corner | null>(null);
  const [editingLength, setEditingLength] = useState<LengthEdit | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const status = useMemo(() => live ?? { scene: committed, ...checkRoom(committed) }, [live, committed]);

  useEffect(() => {
    onDraft?.(status);
  }, [status, onDraft]);

  // The frame is fixed while dragging, so the room doesn't slide under the pointer.
  const [frameScene, setFrameScene] = useState(committed);
  const frame = useMemo(() => {
    const box = roomBounds(frameScene.room);
    const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * 0.18 + 300;
    return { x: box.minX - pad, y: box.minY - pad, w: box.maxX - box.minX + pad * 2, h: box.maxY - box.minY + pad * 2 };
  }, [frameScene]);
  // The tools float over the top of the canvas; the drawing starts below them,
  // so no wall ever sits under a toolbar where a click on it would be lost.
  const toolsRef = useRef<HTMLDivElement>(null);
  const [toolsBottom, setToolsBottom] = useState(0);
  useEffect(() => {
    const tools = toolsRef.current;
    if (!tools) return;
    const observer = new ResizeObserver(() => setToolsBottom(tools.offsetTop + tools.offsetHeight));
    observer.observe(tools);
    return () => observer.disconnect();
  }, []);
  const [mmPerPx, setMmPerPx] = useState(10);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const rect = svg.getBoundingClientRect();
      const height = rect.height - toolsBottom;
      if (rect.width && height > 0) setMmPerPx(Math.max(frame.w / rect.width, frame.h / height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [frame, toolsBottom]);

  const push = (next: Scene) => {
    setHistory((h) => ({ list: [...h.list.slice(0, h.at + 1), next].slice(-100), at: Math.min(h.at + 1, 99) }));
    setFrameScene(next);
  };
  /** Keep an edit if the API would accept it; else say why and keep the room as it was. */
  const apply = (result: RoomEditResult, { allowStraight = false } = {}) => {
    const blocking = result.problems.filter((p) => !(allowStraight && p.startsWith("Walls must turn")));
    if (blocking.length) {
      setNotice(blocking[0]!);
      return false;
    }
    setNotice(null);
    push(result.scene);
    return true;
  };

  const toPlan = (clientX: number, clientY: number): Corner => {
    const matrix = svgRef.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix);
    return [p.x, p.y];
  };

  const walls = wallInfos(shown.room);
  const verts: Corner[] = shown.room.vertices.map((p) => [p.x_mm, p.y_mm]);
  const n = verts.length;

  /** Snap a corner to the grid, and level with its neighbours so walls stay straight. */
  const snapCorner = (point: Corner, index: number | null, free: boolean, neighbours: Corner[]): Corner => {
    if (free) return [Math.round(point[0]), Math.round(point[1])];
    let [x, y] = [snapTo(point[0], GRID_MM), snapTo(point[1], GRID_MM)];
    const reach = SNAP_PX * mmPerPx;
    for (const other of neighbours) {
      if (Math.abs(other[0] - point[0]) < reach) x = other[0];
      if (Math.abs(other[1] - point[1]) < reach) y = other[1];
    }
    void index;
    return [x, y];
  };

  const startCorner = (event: React.PointerEvent, index: number) => {
    if (tool !== "edit") return;
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    setSelection({ kind: "corner", index });
    setDrag({ kind: "corner", index, base: committed, pointerId: event.pointerId });
  };
  const startWall = (event: React.PointerEvent, index: number) => {
    event.stopPropagation();
    const point = toPlan(event.clientX, event.clientY);
    if (tool === "niche") {
      placeNiche(index, point);
      return;
    }
    if (tool !== "edit") return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    setSelection({ kind: "wall", index });
    setDrag({ kind: "wall", index, base: committed, start: point, pointerId: event.pointerId });
  };

  const onMove = (event: React.PointerEvent) => {
    const point = toPlan(event.clientX, event.clientY);
    if (tool === "draw") {
      setHover(drawn.length ? snapCorner(point, null, event.altKey, [drawn[drawn.length - 1]!, drawn[0]!]) : snapCorner(point, null, event.altKey, []));
      return;
    }
    if (!drag) return;
    if (drag.kind === "corner") {
      const base = drag.base.room.vertices.map((p): Corner => [p.x_mm, p.y_mm]);
      const m = base.length;
      const neighbours = [base[(drag.index - 1 + m) % m]!, base[(drag.index + 1) % m]!];
      setLive(moveCorner(drag.base, drag.index, snapCorner(point, drag.index, event.altKey, neighbours)));
    } else {
      const wall = wallInfos(drag.base.room)[drag.index]!;
      const moved = (point[0] - drag.start[0]) * wall.inward[0] + (point[1] - drag.start[1]) * wall.inward[1];
      setLive(moveWall(drag.base, drag.index, event.altKey ? Math.round(moved) : snapTo(moved, GRID_MM)));
    }
  };
  const onUp = () => {
    if (!drag) return;
    if (live) apply(live, { allowStraight: true });
    setLive(null);
    setDrag(null);
  };

  const placeNiche = (index: number, point: Corner) => {
    placeNicheAt(index, snapTo(alongWall(walls[index]!, point).along, GRID_MM));
  };
  const placeNicheAt = (index: number, centre: number) => {
    const width = parseLengthInRange(niche.width, unit, { min: 100, max: 20_000 });
    const depth = parseLengthInRange(niche.depth, unit, { min: 100, max: 20_000 });
    if (!width.ok || !depth.ok) {
      setNotice("Enter the niche's width and depth first.");
      return;
    }
    if (apply(addNiche(committed, index, centre, width.mm, niche.inward ? -depth.mm : depth.mm))) {
      setTool("edit");
      setSelection({ kind: "wall", index: index + 2 });
    }
  };

  const insertAt = (event: React.MouseEvent, index: number) => {
    if (tool !== "edit") return;
    const point = toPlan(event.clientX, event.clientY);
    const a = verts[index]!;
    const b = verts[(index + 1) % n]!;
    const along = (point[0] - a[0]) * (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]) +
      (point[1] - a[1]) * (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    insertAlong(index, along);
  };
  const insertMiddle = (index: number) => {
    if (tool === "edit") insertAlong(index, walls[index]!.lengthMm / 2);
  };
  const insertAlong = (index: number, along: number) => {
    if (n >= 64) {
      setNotice("A room can have at most 64 corners.");
      return;
    }
    if (apply(insertCorner(committed, index, snapTo(along, GRID_MM)), { allowStraight: true })) {
      setSelection({ kind: "corner", index: index + 1 });
      setNotice("Corner added. Drag it to bend the wall, or press Delete to remove it.");
    }
  };

  const clickCanvas = (event: React.PointerEvent) => {
    if (tool !== "draw") {
      setSelection(null);
      return;
    }
    const point = hover ?? toPlan(event.clientX, event.clientY);
    const first = drawn[0];
    if (first && drawn.length >= 3 && Math.hypot(point[0] - first[0], point[1] - first[1]) < SNAP_PX * 1.5 * mmPerPx) {
      const vertices = drawn.map(([x, y]) => ({ x_mm: Math.round(x), y_mm: Math.round(y) }));
      const problem = outlineProblem(vertices.map((p) => ({ x_mm: p.x_mm - Math.min(...vertices.map((v) => v.x_mm)) + 0, y_mm: p.y_mm - Math.min(...vertices.map((v) => v.y_mm)) })));
      if (problem) {
        setNotice(problem);
        return;
      }
      const minX = Math.min(...vertices.map((p) => p.x_mm));
      const minY = Math.min(...vertices.map((p) => p.y_mm));
      const shifted = vertices.map((p) => ({ x_mm: p.x_mm - Math.min(0, minX), y_mm: p.y_mm - Math.min(0, minY) }));
      const next: Scene = { ...committed, room: { ...committed.room, vertices: shifted, openings: [] } };
      push(next);
      setDrawn([]);
      setTool("edit");
      setNotice(null);
      return;
    }
    setDrawn([...drawn, point]);
  };

  const removeSelected = () => {
    if (selection?.kind !== "corner") return;
    if (apply(deleteCorner(committed, selection.index))) setSelection(null);
  };

  const undo = () => setHistory((h) => {
    const at = Math.max(0, h.at - 1);
    setFrameScene(h.list[at]!);
    return { ...h, at };
  });
  const redo = () => setHistory((h) => {
    const at = Math.min(h.list.length - 1, h.at + 1);
    setFrameScene(h.list[at]!);
    return { ...h, at };
  });

  const onKey = (event: React.KeyboardEvent) => {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const mod = event.ctrlKey || event.metaKey;
    let handled = true;
    if (mod && event.key.toLowerCase() === "z") (event.shiftKey ? redo : undo)();
    else if (mod && event.key.toLowerCase() === "y") redo();
    else if (event.key === "Delete" || event.key === "Backspace") removeSelected();
    else if (event.key === "Escape") {
      setDrawn([]);
      setTool("edit");
      setSelection(null);
    } else if (selection?.kind === "corner" && event.key.startsWith("Arrow")) {
      // Arrows move the selected corner: 10 mm, or 100 mm with Shift.
      const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key] ?? [0, 0];
      const step = event.shiftKey ? 100 : 10;
      const p = committed.room.vertices[selection.index]!;
      apply(moveCorner(committed, selection.index, [p.x_mm + dx! * step, p.y_mm + dy! * step]), { allowStraight: true });
    } else if (selection?.kind === "wall" && event.key === "Enter") {
      // Enter types the wall's length, or with the niche tool adds a niche in its middle.
      const wall = walls[selection.index]!;
      if (tool === "niche") placeNicheAt(selection.index, snapTo(wall.lengthMm / 2, GRID_MM));
      else openLength(selection.index);
    } else if (selection?.kind === "wall" && (event.key === "+" || event.key === "Insert")) {
      // + adds a corner in the middle of the selected wall, as a double-click does.
      insertMiddle(selection.index);
    } else if (selection?.kind === "wall" && event.key.startsWith("Arrow")) {
      // Arrows push the selected wall in or out along its normal.
      const wall = walls[selection.index]!;
      const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key] ?? [0, 0];
      const step = event.shiftKey ? 100 : 10;
      const into = Math.sign(dx! * wall.inward[0] + dy! * wall.inward[1]);
      if (into) apply(moveWall(committed, selection.index, into * step));
    } else handled = false;
    if (handled) {
      event.preventDefault();
      // The studio's own shortcuts must not also act on these keys.
      event.stopPropagation();
    }
  };

  /** Type a wall's length in a field laid over its label on the plan. */
  const openLength = (index: number) => {
    const wall = walls[index];
    const svg = svgRef.current;
    if (!wall) return;
    const a = verts[index]!;
    const b = verts[(index + 1) % n]!;
    const label: Corner = [(a[0] + b[0]) / 2 - wall.inward[0] * 22 * mmPerPx, (a[1] + b[1]) / 2 - wall.inward[1] * 22 * mmPerPx];
    const box = svg?.parentElement?.getBoundingClientRect();
    const ctm = svg?.getScreenCTM();
    let at: LengthEdit["at"] = null;
    if (box && ctm) {
      const p = new DOMPoint(label[0], label[1]).matrixTransform(ctm);
      // Kept inside the canvas, however near its edge the wall is.
      at = {
        x: Math.min(Math.max(p.x - box.left, 150), box.width - 150),
        y: Math.min(Math.max(p.y - box.top, 28), box.height - 28),
      };
    }
    setEditingLength({ index, text: formatLength(wall.lengthMm, unit), at });
  };
  /** A length typed in the walls list: one step, refused with a reason like any other edit. */
  const setLengthFromList = (index: number, text: string) => {
    const parsed = parseLengthInRange(text, unit, { min: 100, max: LIMITS.roomSide.max });
    if (!parsed.ok) {
      setNotice(parsed.reason);
      return false;
    }
    if (Math.round(parsed.mm) === Math.round(walls[index]!.lengthMm)) return true;
    return apply(setWallLength(committed, index, parsed.mm));
  };

  const commitLength = () => {
    if (!editingLength) return;
    const parsed = parseLengthInRange(editingLength.text, unit, { min: 100, max: LIMITS.roomSide.max });
    if (!parsed.ok) {
      setNotice(parsed.reason);
      return;
    }
    apply(setWallLength(committed, editingLength.index, parsed.mm));
    setEditingLength(null);
  };

  const px = mmPerPx;
  const outline = verts.map(([x, y]) => `${x},${y}`).join(" ");
  const outsideNames = new Set(status.outside);
  // A corner on a straight wall is a step in the middle of an edit, not a mistake:
  // it gets a hint, though Done waits until it is bent or removed.
  const isStraight = (p: string) => p.startsWith("Walls must turn");
  const problems = status.problems.filter((p) => !isStraight(p));
  const hint = notice ?? (status.problems.some(isStraight)
    ? "A corner sits on a straight wall. Drag it to bend the wall, or select it and press Delete."
    : null);
  const canFinish = !drag && status.problems.length === 0;

  const tools = [
    ["edit", "Move walls", <WallsIcon key="i" />],
    ["niche", "Add niche", <NicheIcon key="i" />],
    ["draw", "Draw outline", <PencilIcon key="i" />],
  ] as const;

  return (
    <div className="relative h-full min-h-0" data-testid="room-builder">
      <div className="absolute inset-0" onKeyDown={onKey} tabIndex={0} aria-label="Room outline editor"
        role="application" aria-describedby="builder-keys">
        <p id="builder-keys" className="sr-only">
          Tab moves between walls and corners. Arrow keys move the selected wall or corner by 10 mm, with
          Shift by 100 mm. Enter types the selected wall&apos;s length, or with the niche tool adds a niche in
          its middle. Plus adds a corner in the middle of the wall. Delete removes the selected corner.
        </p>
        <svg ref={svgRef} className="plan h-full w-full touch-none select-none" data-testid="builder-plan"
          viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`} style={{ paddingTop: toolsBottom }}
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerDown={clickCanvas}
          onPointerLeave={() => setHover(null)}>
          <polygon points={outline} className="fill-wash" stroke="none" />
          {shown.items.map((item) => (
            <polygon key={item.id} points={footprint(item).map(([x, y]) => `${x},${y}`).join(" ")}
              className={outsideNames.has(item.name) ? "fill-conflict-wash stroke-conflict" : "fill-sheet stroke-muted"}
              strokeWidth={1} opacity={0.8} pointerEvents="none" data-testid="builder-item" data-name={item.name}
              data-outside={outsideNames.has(item.name)} />
          ))}
          {walls.map((wall) => {
            const a = verts[wall.index]!;
            const b = verts[(wall.index + 1) % n]!;
            const selected = selection?.kind === "wall" && selection.index === wall.index;
            return (
              <g key={`w${wall.index}`}>
                <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={selected ? 5 : 4}
                  className={selected ? "stroke-wood" : "stroke-ink"} strokeLinecap="round" pointerEvents="none" />
                <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={18} stroke="transparent"
                  className={tool === "niche" ? "cursor-copy" : "cursor-move"}
                  data-testid="builder-wall" data-wall={wall.letter} data-length={Math.round(wall.lengthMm)}
                  role="button" aria-label={`Wall ${wall.letter}, ${withUnit(wall.lengthMm, unit)}`}
                  tabIndex={0} aria-pressed={selected} onFocus={() => setSelection({ kind: "wall", index: wall.index })}
                  onPointerDown={(e) => startWall(e, wall.index)} onDoubleClick={(e) => insertAt(e, wall.index)} />
              </g>
            );
          })}
          {shown.room.openings.map((opening) => {
            const wall = walls[opening.wall_index];
            if (!wall) return null;
            const s = [wall.near[0] + wall.along[0] * opening.offset_mm, wall.near[1] + wall.along[1] * opening.offset_mm];
            const e = [s[0]! + wall.along[0] * opening.width_mm, s[1]! + wall.along[1] * opening.width_mm];
            return (
              <line key={opening.id} x1={s[0]} y1={s[1]} x2={e[0]} y2={e[1]} strokeWidth={6}
                className={opening.kind === "window" ? "stroke-olive" : "stroke-wood-ink"} pointerEvents="none"
                data-testid="builder-opening" data-name={opening.name} />
            );
          })}
          {walls.map((wall) => {
            const a = verts[wall.index]!;
            const b = verts[(wall.index + 1) % n]!;
            const mid: Corner = [(a[0] + b[0]) / 2 - wall.inward[0] * 22 * px, (a[1] + b[1]) / 2 - wall.inward[1] * 22 * px];
            let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
            if (angle > 90 || angle < -90) angle += 180;
            return (
              <text key={`l${wall.index}`} x={mid[0]} y={mid[1]} transform={`rotate(${angle} ${mid[0]} ${mid[1]})`}
                textAnchor="middle" dominantBaseline="middle" fontSize={12 * px}
                className="cursor-text fill-ink font-medium" data-testid="builder-length" data-wall={wall.letter}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => openLength(wall.index)}>
                {wallLabel(wall.letter, wall.lengthMm, unit, px)}
              </text>
            );
          })}
          {verts.map(([x, y], index) => {
            const selected = selection?.kind === "corner" && selection.index === index;
            return (
              <circle key={`c${index}`} cx={x} cy={y} r={(selected ? 8 : 6) * px}
                className={selected ? "fill-wood stroke-sheet" : "fill-sheet stroke-ink"} strokeWidth={2}
                style={{ cursor: tool === "edit" ? "grab" : undefined }}
                data-testid="builder-corner" data-index={index}
                role="button" aria-label={`Corner ${index + 1}`}
                tabIndex={tool === "edit" ? 0 : -1} aria-pressed={selected}
                onFocus={() => setSelection({ kind: "corner", index })}
                onPointerDown={(e) => startCorner(e, index)} />
            );
          })}
          {tool === "draw" && drawn.length > 0 && (
            <polyline points={[...drawn, ...(hover ? [hover] : [])].map(([x, y]) => `${x},${y}`).join(" ")}
              className="fill-none stroke-wood" strokeWidth={3} strokeDasharray="8 5" pointerEvents="none" />
          )}
          {tool === "draw" && drawn.map(([x, y], i) => (
            <circle key={`d${i}`} cx={x} cy={y} r={(i === 0 ? 8 : 5) * px} className="fill-wood" pointerEvents="none" />
          ))}
        </svg>
      </div>

      {/* Tools float over the canvas's top edge, above the drawing, outside the editor's own key handling. */}
      <div ref={toolsRef} className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col items-start gap-2">
        <div className="flex w-full flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto">
            <div className="veil inline-flex rounded-sm p-1" role="group" aria-label="Wall tool">
              {tools.map(([value, label, icon]) => (
                <button key={value} type="button" className="segment segment-dark gap-1.5" aria-pressed={tool === value}
                  disabled={value === "draw" && committed.room.openings.length > 0}
                  title={value === "draw" && committed.room.openings.length > 0 ? "Remove the doors and windows first: a new outline has no walls for them yet." : undefined}
                  onClick={() => {
                    setTool(value);
                    setDrawn([]);
                    setNotice(value === "niche" ? "Click a wall where the niche goes." : value === "draw" ? "Click each corner in turn; click the first corner to close the room." : null);
                  }}>
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="veil pointer-events-auto flex items-center gap-0.5 rounded-sm p-1">
            <button type="button" className="tool size-9" onClick={undo} disabled={history.at === 0}
              aria-label="Undo wall change" data-tip="Undo (Ctrl+Z)" data-tip-side="bottom">
              <UndoIcon size={18} />
            </button>
            <button type="button" className="tool size-9" onClick={redo} disabled={history.at >= history.list.length - 1}
              aria-label="Redo wall change" data-tip="Redo (Ctrl+Shift+Z)" data-tip-side="bottom">
              <RedoIcon size={18} />
            </button>
            {selection?.kind === "corner" && (
              <button type="button" className="btn btn-quiet animate-rise" onClick={removeSelected}>Remove corner</button>
            )}
            {(onCancel || onDone) && <span aria-hidden className="mx-1 h-6 w-px bg-ink/12" />}
            {onCancel && <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>}
            {onDone && (
              <button type="button" className="btn btn-primary min-w-20" disabled={!canFinish}
                onClick={() => onDone(committed)}>
                Done
              </button>
            )}
          </div>
        </div>
        {tool === "niche" && (
          <div className="veil pointer-events-auto flex animate-rise flex-wrap items-center gap-x-3 gap-y-1.5 rounded-sm px-3 py-2 text-xs">
            <label className="flex items-center gap-1.5">Width
              <input className="field figures w-16 py-1" aria-label={`Niche width (${unit})`} inputMode="decimal"
                value={niche.width} onKeyDown={noSubmit} onChange={(e) => setNiche({ ...niche, width: e.target.value })} />
            </label>
            <label className="flex items-center gap-1.5">Depth
              <input className="field figures w-16 py-1" aria-label={`Niche depth (${unit})`} inputMode="decimal"
                value={niche.depth} onKeyDown={noSubmit} onChange={(e) => setNiche({ ...niche, depth: e.target.value })} />
            </label>
            <span className="text-muted">{unit}</span>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" className="accent-(--color-accent)" checked={niche.inward}
                onChange={(e) => setNiche({ ...niche, inward: e.target.checked })} />
              Into the room (a box or chimney breast)
            </label>
          </div>
        )}
      </div>

      {editingLength && (
        <div
          className="float-high absolute z-20 flex animate-rise items-center gap-1.5 p-1.5"
          style={editingLength.at
            ? { left: editingLength.at.x, top: editingLength.at.y, translate: "-50% -50%" }
            : { left: "50%", top: 64, translate: "-50% 0" }}>
          <span aria-hidden className="grid size-7 place-items-center rounded-xs bg-ink text-xs font-semibold text-sheet">
            {walls[editingLength.index]?.letter}
          </span>
          <label className="sr-only" htmlFor="wall-length">
            Wall {walls[editingLength.index]?.letter} length ({unit})
          </label>
          <input id="wall-length" className="field figures w-24 py-1" autoFocus inputMode="decimal" value={editingLength.text}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setEditingLength({ ...editingLength, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                // Inside the new-room form, Enter must not submit it.
                e.preventDefault();
                commitLength();
              }
              if (e.key === "Escape") setEditingLength(null);
              e.stopPropagation();
            }} />
          <span className="text-xs text-muted">{unit}</span>
          <button type="button" className="btn btn-primary py-1" onClick={commitLength}>Set</button>
          <button type="button" className="btn btn-quiet btn-icon size-8" aria-label="Keep the length"
            onClick={() => setEditingLength(null)}>
            <CloseIcon />
          </button>
        </div>
      )}

      <div className={`pointer-events-none absolute inset-x-3 flex flex-col items-center gap-1.5 ${bottomInset ? "bottom-20" : "bottom-3"}`}
        aria-live="polite">
        {problems.length > 0 && (
          <p className="pointer-events-auto max-w-xl rounded-sm bg-conflict-wash px-3 py-2 text-sm text-conflict shadow-raise" data-testid="builder-problem">
            {problems[0]}
          </p>
        )}
        {problems.length === 0 && hint && (
          <p className="veil pointer-events-auto max-w-xl animate-rise rounded-sm px-3 py-2 text-sm" data-testid="builder-notice">{hint}</p>
        )}
        {status.outside.length > 0 && (
          <p className="pointer-events-auto max-w-xl rounded-sm bg-caution-wash px-3 py-2 text-sm text-caution shadow-raise" data-testid="builder-outside">
            Outside the new walls: {status.outside.join(", ")}. Nothing is moved; the fit check will flag them.
          </p>
        )}
      </div>

      {panel && createPortal(
        <WallsPanel walls={walls} verts={verts} unit={unit}
          selected={selection?.kind === "wall" ? selection.index : null}
          onSelect={(index) => setSelection({ kind: "wall", index })}
          onLength={setLengthFromList} />,
        panel,
      )}
    </div>
  );
}

type LengthEdit = {
  index: number;
  text: string;
  /** Where the wall's label is in the canvas, in pixels; null centres the field. */
  at: { x: number; y: number } | null;
};

/** The shoelace area of an outline, in square metres. */
function floorArea(verts: Corner[]) {
  let twice = 0;
  verts.forEach(([x, y], i) => {
    const [nx, ny] = verts[(i + 1) % verts.length]!;
    twice += x * ny - nx * y;
  });
  return Math.abs(twice) / 2 / 1_000_000;
}

/**
 * Beside the plan: what the outline adds up to, and every wall's length as a
 * field, for the exact figures a tape measure gives. Focusing a wall selects
 * it on the plan.
 */
function WallsPanel({ walls, verts, unit, selected, onSelect, onLength }: {
  walls: ReturnType<typeof wallInfos>;
  verts: Corner[];
  unit: DisplayUnit;
  selected: number | null;
  onSelect: (index: number) => void;
  onLength: (index: number, text: string) => boolean;
}) {
  const perimeter = walls.reduce((sum, wall) => sum + wall.lengthMm, 0);
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-3 gap-2">
        <Figure label="Floor area">{floorArea(verts).toFixed(1)} m²</Figure>
        <Figure label="Perimeter">{formatLength(perimeter, "m")} m</Figure>
        <Figure label="Corners">{verts.length}</Figure>
      </dl>
      <section aria-labelledby="walls-list-title" className="space-y-2">
        <h3 id="walls-list-title" className="section-title">Walls</h3>
        <ul className="space-y-1">
          {walls.map((wall) => (
            <li key={`${wall.letter}:${Math.round(wall.lengthMm)}:${unit}`}>
              <WallRow letter={wall.letter} lengthMm={wall.lengthMm} unit={unit} selected={selected === wall.index}
                onFocus={() => onSelect(wall.index)} onCommit={(text) => onLength(wall.index, text)} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="walls-how-title" className="space-y-2">
        <h3 id="walls-how-title" className="section-title">On the plan</h3>
        <ul className="space-y-1.5 text-sm text-muted">
          <Gesture keys="Drag">a wall or a corner to move it</Gesture>
          <Gesture keys="Double-click">a wall to add a corner</Gesture>
          <Gesture keys="Click">a length to type it</Gesture>
          <Gesture keys="Arrows">nudge 10 mm, with Shift 100 mm</Gesture>
        </ul>
        <p className="text-xs text-muted">
          Doors and windows move with their walls. Done keeps the new shape as one change you can undo.
        </p>
      </section>
    </div>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-sm bg-wash px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="figures text-[15px] font-semibold">{children}</dd>
    </div>
  );
}

function Gesture({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <li className="flex items-baseline gap-2">
      <kbd className="kbd shrink-0">{keys}</kbd>
      <span>{children}</span>
    </li>
  );
}

function WallRow({ letter, lengthMm, unit, selected, onFocus, onCommit }: {
  letter: string;
  lengthMm: number;
  unit: DisplayUnit;
  selected: boolean;
  onFocus: () => void;
  onCommit: (text: string) => boolean;
}) {
  const [text, setText] = useState(formatLength(lengthMm, unit));
  const commit = () => {
    if (!onCommit(text)) setText(formatLength(lengthMm, unit));
  };
  return (
    <label className={`flex items-center gap-2.5 rounded-sm px-2 py-1.5 transition-colors duration-150 ${selected ? "bg-accent-wash" : "hover:bg-wash"}`}>
      <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-xs text-xs font-semibold ${selected ? "bg-accent text-sheet" : "bg-ink/8"}`}>
        {letter}
      </span>
      <span className="sr-only">Wall {letter} ({unit})</span>
      <input className="field figures min-w-0 flex-1 py-1" inputMode="decimal" value={text}
        onFocus={(event) => {
          onFocus();
          event.currentTarget.select();
        }}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
          if (event.key === "Escape") setText(formatLength(lengthMm, unit));
        }} />
      <span aria-hidden className="w-6 text-xs text-muted">{unit}</span>
    </label>
  );
}
