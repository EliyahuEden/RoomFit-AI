"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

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

/** The same words the studio uses; the sample only ever shows engine results. */
export function sampleStatus(state: SampleState): { text: string; tone: Tone } {
  if (state.status === "invalid") {
    return { text: `${state.errors} ${state.errors === 1 ? "conflict" : "conflicts"}`, tone: "conflict" };
  }
  if (state.status === "valid") return { text: "Passed all checks", tone: "ok" };
  return { text: "No conflicts · partly checked", tone: "caution" };
}

/**
 * The hero's sample room: a problem and two engine-checked fixes. Furniture
 * glides between arrangements (instantly with reduced motion). 3D loads only
 * when asked for.
 */
export function SampleRoom() {
  const [index, setIndex] = useState(0);
  const [show3d, setShow3d] = useState(false);
  const state = STATES[index]!;
  const status = sampleStatus(state);
  const conflicts = new Set(state.conflict_ids);

  return (
    <figure className="surface overflow-hidden" data-testid="sample-room">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="inline-flex rounded-md bg-wash p-0.5" role="group" aria-label="Arrangement">
          {STATES.map((option, i) => (
            <button key={option.id} type="button" className="segment" aria-pressed={i === index}
              onClick={() => setIndex(i)}>
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-quiet min-h-8 text-xs" aria-pressed={show3d}
          onClick={() => setShow3d((value) => !value)}>
          {show3d ? "Back to plan" : "See it in 3D"}
        </button>
      </div>
      <div className="relative aspect-[9/8] bg-sheet">
        {show3d ? (
          <RoomView3D scene={state.scene} selectedId={null} conflictIds={conflicts}
            onSelect={() => undefined} />
        ) : (
          <SamplePlan scene={state.scene} conflictIds={conflicts} />
        )}
      </div>
      <figcaption className="space-y-2 border-t border-line px-4 py-3" aria-live="polite">
        <StatusBadge tone={status.tone} testId="sample-status">{status.text}</StatusBadge>
        <ul className="space-y-1 text-sm">
          {state.messages.slice(0, 2).map((message) => (
            <li key={message} className="flex gap-1.5">
              <span className={`mt-0.5 shrink-0 ${state.errors ? "text-conflict" : "text-caution"}`}>
                {state.errors ? <ConflictIcon size={14} /> : <CautionIcon size={14} />}
              </span>
              {message}
            </li>
          ))}
          {state.messages.length === 0 && (
            <li className="text-muted">Collisions, walls, ceiling, door swing, access space and walking routes all checked.</li>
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

function SamplePlan({ scene, conflictIds }: { scene: Scene; conflictIds: Set<string> }) {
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
        <pattern id="sample-hatch" width={text * 0.55} height={text * 0.55}
          patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={text * 0.55} className="stroke-conflict" strokeWidth={1.5} />
        </pattern>
      </defs>
      <polygon points={points(outline)} className="fill-paper stroke-ink" strokeWidth={2.5} />
      {wallInfos(scene.room).map((wall) => {
        const x = wall.near[0] + (wall.along[0] * wall.lengthMm) / 2 - wall.inward[0] * pad * 0.5;
        const y = wall.near[1] + (wall.along[1] * wall.lengthMm) / 2 - wall.inward[1] * pad * 0.5;
        return (
          <text key={wall.index} x={x} y={y} fontSize={text * 0.8} textAnchor="middle"
            dominantBaseline="central" className="fill-muted"
            transform={wall.horizontal ? undefined : `rotate(-90 ${x} ${y})`}>
            {withUnit(wall.lengthMm, scene.display_unit)}
          </text>
        );
      })}
      {order.map((item) => {
        const conflicted = conflictIds.has(item.id);
        const w = item.width_mm;
        const d = item.depth_mm;
        const label = w > item.name.length * text * 0.62 && d > text * 1.4;
        return (
          <g key={item.id} className="sample-item"
            style={{ transform: `translate(${item.x_mm}px, ${item.y_mm}px) rotate(${item.rotation_deg}deg)` }}>
            <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={planFill(item, catalog)}
              className={conflicted ? "stroke-conflict" : "stroke-ink"}
              strokeWidth={conflicted ? 2.5 : 1.2} />
            {conflicted && <rect x={-w / 2} y={-d / 2} width={w} height={d} fill="url(#sample-hatch)" />}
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
      <Openings room={scene.room} conflictIds={new Set()} />
    </svg>
  );
}
