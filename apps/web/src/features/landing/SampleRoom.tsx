"use client";

import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";

import { CautionIcon, ConflictIcon } from "@/components/icons";
import { StatusBadge, type Tone } from "@/components/StatusBadge";
import { useCatalog } from "@/features/catalog/useCatalog";
import { planFill } from "@/features/studio/colors";
import { Openings, points } from "@/features/studio/PlanFeatures";
import { roomBounds } from "@/lib/scene/footprint";
import type { Scene } from "@/lib/scene/types";
import { withUnit } from "@/lib/scene/units";
import { wallInfos } from "@/lib/scene/openings";

import samples from "./samples.json";

const RoomView3D = dynamic(() => import("@/features/studio/RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading the 3D view…</p>,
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

/** One mat module, in millimetres: the floor is drawn laid with them. */
const MAT = { long: 1800, short: 900 };

/** The same words the studio uses; the sample only ever shows engine results. */
export function sampleStatus(state: SampleState): { text: string; tone: Tone } {
  if (state.status === "invalid") {
    return { text: `${state.errors} ${state.errors === 1 ? "conflict" : "conflicts"}`, tone: "conflict" };
  }
  if (state.status === "valid") return { text: "Passed all checks", tone: "ok" };
  return { text: "No conflicts · partly checked", tone: "caution" };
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
 * The hero's sample room: a problem and two engine-checked fixes, in plan and
 * in 3D. The arrangement track slides like a screen and the furniture glides to
 * match (instantly with reduced motion). On narrow screens 3D loads only when
 * asked for.
 */
export function SampleRoom() {
  const [index, setIndex] = useState(0);
  const [asked3d, setAsked3d] = useState(false);
  const wide = useWide();
  const show3d = wide || asked3d;
  const state = STATES[index]!;
  const status = sampleStatus(state);
  const conflicts = new Set(state.conflict_ids);

  return (
    <figure className="flex h-full flex-col bg-sheet" data-testid="sample-room">
      <div className={`grid flex-1 gap-px p-4 sm:p-6 ${show3d ? "lg:grid-cols-2" : ""}`}>
        <div className="relative aspect-[9/8] bg-straw-light lg:aspect-auto lg:min-h-[26rem]">
          <SamplePlan scene={state.scene} conflictIds={conflicts} messages={state.messages} />
        </div>
        {show3d && (
          <div className="relative aspect-[9/8] border-band bg-paper max-lg:mt-4 lg:aspect-auto lg:min-h-[26rem] lg:border-s-4">
            <RoomView3D scene={state.scene} selectedId={null} conflictIds={conflicts} floor="mats"
              onSelect={() => undefined} />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6 sm:pb-5">
        <div role="group" aria-label="Arrangement"
          className="relative grid flex-1 grid-cols-3 border-2 border-band bg-straw-light">
          <span aria-hidden="true" className="track-panel absolute inset-y-0 start-0 w-1/3 bg-band"
            style={{ transform: `translateX(${index * 100}%)` }} />
          {STATES.map((option, i) => (
            <button key={option.id} type="button" aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className="relative min-h-11 cursor-pointer px-2 text-sm font-semibold text-ink transition-colors duration-300 aria-pressed:text-band-text">
              {option.label}
            </button>
          ))}
        </div>
        {!wide && (
          <button type="button" className="btn min-h-10" aria-pressed={asked3d}
            onClick={() => setAsked3d((value) => !value)}>
            {asked3d ? "Hide 3D" : "See it in 3D"}
          </button>
        )}
      </div>

      <figcaption className="space-y-2 border-t border-line px-4 py-4 sm:px-6" aria-live="polite">
        <StatusBadge tone={status.tone} testId="sample-status">{status.text}</StatusBadge>
        <ul className="space-y-1 text-sm">
          {state.messages.slice(0, 3).map((message) => (
            <li key={message} className="flex gap-1.5">
              <span className={`mt-0.5 shrink-0 ${state.errors ? "text-conflict" : "text-caution"}`}>
                {state.errors ? <ConflictIcon size={14} /> : <CautionIcon size={14} />}
              </span>
              {message}
            </li>
          ))}
          {state.messages.length === 0 && (
            <li className="text-muted">
              Collisions, walls, ceiling, door swing, access space and walking routes all checked.
            </li>
          )}
        </ul>
        <p className="text-xs text-muted">
          Real results: these statuses and messages come from RoomFit’s fit engine, and options A
          and B from its layout generator.
        </p>
      </figcaption>
    </figure>
  );
}

function SamplePlan({
  scene,
  conflictIds,
  messages,
}: {
  scene: Scene;
  conflictIds: Set<string>;
  messages: string[];
}) {
  const { catalog } = useCatalog();
  const box = roomBounds(scene.room);
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const pad = span * 0.1;
  const text = span / 30;
  const outline = scene.room.vertices.map((v) => [v.x_mm, v.y_mm] as [number, number]);
  const order = [...scene.items].sort((a, b) => Number(b.kind === "rug") - Number(a.kind === "rug"));

  return (
    <svg className="plan absolute inset-0 h-full w-full"
      viewBox={`${box.minX - pad} ${box.minY - pad} ${box.maxX - box.minX + 2 * pad} ${box.maxY - box.minY + 2 * pad}`}
      role="img" aria-label="Plan of the sample bedroom" preserveAspectRatio="xMidYMid meet">
      <defs>
        {/* Mats laid in running rows, half a mat offset each row. */}
        <pattern id="sample-mats" x={box.minX} y={box.minY} width={MAT.long} height={MAT.long}
          patternUnits="userSpaceOnUse">
          <g fill="none" stroke="var(--color-seam)" strokeOpacity={0.45} strokeWidth={10}>
            <rect x={0} y={0} width={MAT.long} height={MAT.short} />
            <rect x={-MAT.short} y={MAT.short} width={MAT.long} height={MAT.short} />
            <rect x={MAT.short} y={MAT.short} width={MAT.long} height={MAT.short} />
          </g>
        </pattern>
        <pattern id="sample-hatch" width={text * 0.55} height={text * 0.55}
          patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={text * 0.55} className="stroke-conflict" strokeWidth={1.5} />
        </pattern>
        <clipPath id="sample-floor">
          <polygon points={points(outline)} />
        </clipPath>
      </defs>
      <polygon points={points(outline)} className="fill-straw" />
      <rect x={box.minX} y={box.minY} width={box.maxX - box.minX} height={box.maxY - box.minY}
        fill="url(#sample-mats)" clipPath="url(#sample-floor)" />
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
                <rect x={-w / 2} y={-d / 2} width={w} height={d} fill="url(#sample-hatch)"
                  className="stroke-conflict" strokeWidth={2} strokeDasharray="6 4" />
              </>
            ) : (
              <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={planFill(item, catalog)}
                className="stroke-ink" strokeWidth={1.2} />
            )}
            {/* The front edge, so you can see which way it faces. */}
            <line x1={-w / 2 + w * 0.15} y1={d / 2 - Math.min(d * 0.12, text * 0.5)}
              x2={w / 2 - w * 0.15} y2={d / 2 - Math.min(d * 0.12, text * 0.5)}
              className="stroke-ink/35" strokeWidth={2} />
            {label && (
              <text x={0} y={0} fontSize={text * 0.8} textAnchor="middle" dominantBaseline="central"
                className="fill-ink font-medium"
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
  // "Wardrobe needs 600 mm clear in front. Only 200 mm is free…" -> "needs 600 mm, 200 mm free"
  const need = reason.match(/needs (\d[\d\s]*mm)/)?.[1];
  const free = reason.match(/Only (\d[\d\s]*mm) is free/)?.[1];
  const lines = [name, need && free ? `needs ${need}, ${free} free` : "can't stand here"];
  if (more) lines[0] += ` · +${more}`;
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
