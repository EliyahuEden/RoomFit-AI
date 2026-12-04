"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { CautionIcon, CloseIcon, ConflictIcon } from "@/components/icons";
import { StatusBadge, type Tone } from "@/components/StatusBadge";
import { useCatalog } from "@/features/catalog/useCatalog";
import { planFill } from "@/features/studio/colors";
import { Openings, points } from "@/features/studio/PlanFeatures";
import { FACING_SYMBOLS, PlanSymbol } from "@/features/studio/PlanSymbol";
import { roomBounds } from "@/lib/scene/footprint";
import { slotReason } from "@/lib/scene/slotReason";
import type { Scene } from "@/lib/scene/types";
import { withUnit } from "@/lib/scene/units";
import { wallInfos } from "@/lib/scene/openings";

import samples from "./samples.json";

const RoomView3D = dynamic(() => import("@/features/studio/RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-night-muted">Loading the 3D view…</p>,
});

export type SampleState = {
  id: string;
  label: string;
  scene: Scene;
  status: string;
  errors: number;
  messages: string[];
  conflict_ids: string[];
};

export const STATES = samples.states as unknown as SampleState[];
/** The hero's three ways to arrange the room, each passing every check with nothing to warn about. */
export const OPTIONS = STATES.filter((state) => state.errors === 0 && state.messages.length === 0);

/** One mat module, in millimetres: the floor is drawn laid with them. */
const MAT = { long: 1800, short: 900 };

/** The same words the studio uses; the sample only ever shows engine results. */
export function sampleStatus(state: SampleState): { text: string; tone: Tone } {
  if (state.status === "invalid") {
    return { text: `${state.errors} ${state.errors === 1 ? "conflict" : "conflicts"}`, tone: "conflict" };
  }
  if (state.status === "valid") return { text: "Passed all checks", tone: "ok" };
  return { text: "No conflicts, partly checked", tone: "caution" };
}

const WIDE = "(min-width: 1024px)";
function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/**
 * The hero's sample room: one room arranged three ways, each checked by the
 * engine and passing, in 3D on the graphite stage with the plan floating over its corner. The arrangement switch
 * slides and the furniture glides to match (instantly with reduced motion). On
 * narrow screens the plan is the stage and 3D loads only when asked for.
 * Exploring gives the room the whole stage, until it's closed again.
 */
export function SampleRoom({ exploring = false, onExit }: {
  exploring?: boolean;
  /** Leaves the explore mode. */
  onExit?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [asked3d, setAsked3d] = useState(false);
  const wide = useWide();
  const show3d = wide || asked3d || exploring;
  const state = OPTIONS[index]!;
  const status = sampleStatus(state);
  const conflicts = new Set(state.conflict_ids);

  return (
    <figure className="flex min-w-0 flex-col gap-4" data-testid="sample-room" id="demo"
      onKeyDown={(event) => {
        if (event.key === "Escape" && exploring) onExit?.();
      }}>
      <div className={`relative overflow-hidden rounded-xl bg-[#232826] shadow-[0_40px_80px_-40px_rgb(0_0_0/0.7)] ring-1 ring-night-line transition-[height] duration-500 ease-[var(--ease-out-expo)] ${
        exploring
          ? "h-[calc(100svh-13rem)] min-h-[26rem]"
          : show3d ? "h-[26rem] sm:h-[30rem] lg:h-[min(38rem,calc(100svh-16rem))] lg:min-h-[26rem]" : "aspect-[9/8]"
      }`}>
        {show3d ? (
          <>
            <RoomView3D scene={state.scene} selectedId={null} conflictIds={conflicts} floor="mats"
              stage="night" onSelect={() => undefined} />
            {/* The plan, floating over the stage's corner, its slot tags sized to be read there. */}
            <div className="pointer-events-none absolute start-3 bottom-3 aspect-[9/8] w-[min(18rem,42%)] overflow-hidden rounded-lg bg-sheet shadow-float sm:start-4 sm:bottom-4">
              <SamplePlan scene={state.scene} conflictIds={conflicts} messages={state.messages} inset />
            </div>
            {exploring && onExit && (
              <button type="button" onClick={onExit} data-autofocus
                className="veil absolute start-3 top-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full ps-2.5 pe-3.5 text-sm font-semibold text-ink sm:start-4 sm:top-4">
                <CloseIcon size={16} /> Close demo
              </button>
            )}
          </>
        ) : (
          <div className="absolute inset-0 bg-sheet">
            <SamplePlan scene={state.scene} conflictIds={conflicts} messages={state.messages} />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Arrangement"
          className="relative grid min-w-0 flex-1 grid-cols-3 rounded-full bg-night-raised p-1 ring-1 ring-night-line sm:max-w-md">
          <span aria-hidden="true" className="track-panel absolute inset-y-1 start-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-band-text"
            style={{ transform: `translateX(${index * 100}%)` }} />
          {OPTIONS.map((option, i) => (
            <button key={option.id} type="button" aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className="relative min-h-10 cursor-pointer rounded-full px-2 text-sm font-semibold text-band-muted transition-colors duration-300 hover:text-band-text aria-pressed:text-night">
              {option.label}
            </button>
          ))}
        </div>
        {!wide && !exploring && (
          <button type="button" className="btn btn-band min-h-11 rounded-full px-4" aria-pressed={asked3d}
            onClick={() => setAsked3d((value) => !value)}>
            {asked3d ? "Hide 3D" : "See it in 3D"}
          </button>
        )}
      </div>

      <figcaption className="space-y-2" aria-live="polite">
        <StatusBadge tone={status.tone} testId="sample-status">{status.text}</StatusBadge>
        <ul className="space-y-1 text-sm text-band-text">
          {state.messages.slice(0, 3).map((message) => (
            <li key={message} className="flex gap-2">
              <span className={`mt-0.5 shrink-0 ${state.errors ? "text-conflict-glow" : "text-caution-glow"}`}>
                {state.errors ? <ConflictIcon size={14} /> : <CautionIcon size={14} />}
              </span>
              {message}
            </li>
          ))}
          {state.messages.length === 0 && (
            <li className="text-band-muted">
              Collisions, walls, ceiling, door swing, access space and walking routes all checked.
            </li>
          )}
        </ul>
        <p className="text-xs text-pretty text-night-muted">
          Real results: the same room and furniture, arranged three ways by RoomFit’s layout
          generator, each checked by its fit engine.
        </p>
      </figcaption>
    </figure>
  );
}

export function SamplePlan({
  scene,
  conflictIds,
  messages,
  inset = false,
  label = "Plan of the sample bedroom",
}: {
  scene: Scene;
  conflictIds: Set<string>;
  messages: string[];
  /** Drawn small over the 3D stage: larger lettering, so the slot tags stay legible. */
  inset?: boolean;
  label?: string;
}) {
  const { catalog } = useCatalog();
  // Several plans share the page: each needs its own pattern ids.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const box = roomBounds(scene.room);
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const pad = span * 0.1;
  const view = { w: box.maxX - box.minX + 2 * pad, h: box.maxY - box.minY + 2 * pad };
  // Lettering is sized from the drawing's size on screen, so labels read at about
  // 12 px whether the plan fills a phone or floats small over the 3D stage.
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const node = svg.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setDrawn({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const scale = drawn && drawn.w > 0 && drawn.h > 0 ? Math.min(drawn.w / view.w, drawn.h / view.h) : null;
  const text = scale
    ? Math.min(span / 14, Math.max(span / 40, 12 / 0.8 / scale))
    : span / (inset ? 20 : 30);
  const outline = scene.room.vertices.map((v) => [v.x_mm, v.y_mm] as [number, number]);
  const order = [...scene.items].sort((a, b) => Number(b.kind === "rug") - Number(a.kind === "rug"));

  return (
    <svg ref={svg} className="plan absolute inset-0 h-full w-full"
      viewBox={`${box.minX - pad} ${box.minY - pad} ${view.w} ${view.h}`}
      role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      <defs>
        {/* Mats laid in running rows, half a mat offset each row. */}
        <pattern id={`${uid}-mats`} x={box.minX} y={box.minY} width={MAT.long} height={MAT.long}
          patternUnits="userSpaceOnUse">
          <g fill="none" stroke="var(--color-seam)" strokeOpacity={0.45} strokeWidth={10}>
            <rect x={0} y={0} width={MAT.long} height={MAT.short} />
            <rect x={-MAT.short} y={MAT.short} width={MAT.long} height={MAT.short} />
            <rect x={MAT.short} y={MAT.short} width={MAT.long} height={MAT.short} />
          </g>
        </pattern>
        <pattern id={`${uid}-hatch`} width={text * 0.55} height={text * 0.55}
          patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={text * 0.55} className="stroke-conflict" strokeWidth={1.5} />
        </pattern>
        <clipPath id={`${uid}-floor`}>
          <polygon points={points(outline)} />
        </clipPath>
      </defs>
      <polygon points={points(outline)} className="fill-straw" />
      <rect x={box.minX} y={box.minY} width={box.maxX - box.minX} height={box.maxY - box.minY}
        fill={`url(#${uid}-mats)`} clipPath={`url(#${uid}-floor)`} />
      {wallInfos(scene.room).map((wall) => {
        const x = wall.near[0] + (wall.along[0] * wall.lengthMm) / 2 - wall.inward[0] * pad * 0.5;
        const y = wall.near[1] + (wall.along[1] * wall.lengthMm) / 2 - wall.inward[1] * pad * 0.5;
        return (
          <text key={wall.index} x={x} y={y} fontSize={text * 0.8} textAnchor="middle"
            dominantBaseline="central" className="fill-muted font-medium"
            transform={wall.horizontal ? undefined : `rotate(-90 ${x} ${y})`}>
            {withUnit(wall.lengthMm, scene.display_unit)}
          </text>
        );
      })}
      {order.map((item) => {
        const conflicted = conflictIds.has(item.id);
        const w = item.width_mm;
        const d = item.depth_mm;
        const label = !conflicted && w > item.name.length * text * 0.62 && d > text * 1.4;
        return (
          <g key={item.id} className="sample-item"
            style={{ transform: `translate(${item.x_mm}px, ${item.y_mm}px) rotate(${item.rotation_deg}deg)` }}>
            {conflicted ? (
              // Absence is information: where it can't stand, an empty slot, hatched.
              <>
                <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={`url(#${uid}-hatch)`}
                  className="stroke-conflict" strokeWidth={2} strokeDasharray="6 4" />
              </>
            ) : (
              <>
                <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={planFill(item, catalog)}
                  className="stroke-ink" strokeWidth={1.2} />
                <PlanSymbol kind={item.kind} width={w} depth={d} line={1} />
              </>
            )}
            {/* The front edge, so you can see which way it faces. */}
            {!FACING_SYMBOLS.has(item.kind) && <line x1={-w / 2 + w * 0.15} y1={d / 2 - Math.min(d * 0.12, text * 0.5)}
              x2={w / 2 - w * 0.15} y2={d / 2 - Math.min(d * 0.12, text * 0.5)}
              className="stroke-ink/35" strokeWidth={2} />}
            {label && (
              <text x={0} y={0} fontSize={text * 0.8} textAnchor="middle" dominantBaseline="central"
                className="fill-ink font-medium" stroke={planFill(item, catalog)} strokeWidth={text * 0.25}
                strokeLinejoin="round" paintOrder="stroke"
                style={{ transform: `rotate(${-item.rotation_deg}deg)` }}>
                {item.name}
              </text>
            )}
          </g>
        );
      })}
      <polygon points={points(outline)} fill="none" className="stroke-band" strokeWidth={7}
        strokeLinejoin="miter" />
      <Openings room={scene.room} conflictIds={new Set()} />
      {order
        .filter((item) => conflictIds.has(item.id))
        .map((item) => (
          <SlotTag key={item.id} x={item.x_mm} y={item.y_mm} size={text} name={item.name}
            box={box}
            reason={messages.find((m) => m.includes(item.name)) ?? ""}
            more={Math.max(0, messages.filter((m) => m.includes(item.name)).length - 1)} />
        ))}
    </svg>
  );
}

/**
 * The tag hung on an empty slot: the piece and the measured reason it can't
 * stand here, on two lines, kept inside the room.
 */
function SlotTag(props: {
  x: number; y: number; size: number; name: string; reason: string; more: number;
  box: { minX: number; maxX: number; minY: number; maxY: number };
}) {
  const { x, y, size, name, reason, more, box } = props;
  const lines = [name, slotReason(name, reason)];
  if (more) lines[0] += ` (+${more} more)`;
  // Both lines at the plan label size or larger: the reason is the point of the tag.
  const font = size * 0.95;
  const width = Math.max(...lines.map((l) => l.length)) * font * 0.56 + size;
  const height = font * 2.9;
  const left = Math.min(Math.max(x - width / 2, box.minX + size * 0.3), box.maxX - width - size * 0.3);
  const top = Math.min(Math.max(y - height / 2, box.minY + size * 0.3), box.maxY - height - size * 0.3);
  return (
    <g data-testid="slot-tag" transform={`translate(${left} ${top})`}>
      <rect width={width} height={height} className="fill-band" />
      {lines.map((line, i) => (
        <text key={i} x={width / 2} y={font * (1.05 + i * 1.15)} fontSize={font} textAnchor="middle"
          dominantBaseline="central" className={i ? "fill-band-text" : "fill-band-text font-semibold"}
          style={{ fontVariantNumeric: "normal" }}>
          {line}
        </text>
      ))}
    </g>
  );
}
