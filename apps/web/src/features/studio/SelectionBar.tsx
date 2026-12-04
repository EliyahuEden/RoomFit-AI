"use client";

import type { ReactNode } from "react";

import {
  CopyIcon,
  DetailsIcon,
  LockIcon,
  PinIcon,
  RotateLeftIcon,
  RotateRightIcon,
  TrashIcon,
} from "@/components/icons";
import { backAgainstWall } from "@/lib/scene/align";
import { walls } from "@/lib/scene/footprint";
import { formatLength } from "@/lib/scene/units";
import type { DisplayUnit, Item, Room } from "@/lib/scene/types";

/** Where the piece would stand with its back to the wall that needs the smallest move. */
export function nearestWallSpot(item: Item, room: Room) {
  let best: { x_mm: number; y_mm: number; rotation_deg: number } | null = null;
  let bestCost = Infinity;
  walls(room).forEach((_, index) => {
    const spot = backAgainstWall(item, room, index);
    if (!spot) return;
    const turn = Math.abs(((spot.rotation_deg - item.rotation_deg + 540) % 360) - 180);
    // A quarter turn counts like half a metre of moving: prefer keeping its direction.
    const cost = Math.hypot(spot.x_mm - item.x_mm, spot.y_mm - item.y_mm) + turn * (500 / 90);
    if (cost < bestCost) {
      bestCost = cost;
      best = spot;
    }
  });
  return best as { x_mm: number; y_mm: number; rotation_deg: number } | null;
}

/**
 * Quick actions for the selected piece, floating over the canvas: turn, stand it
 * against a wall, duplicate, lock, open its details, remove it. Every action is
 * one store update, so each is one undo step and the engine checks the result.
 */
export function SelectionBar({ item, room, unit, full, onChange, onDuplicate, onRemove, onDetails }: {
  item: Item;
  room: Room;
  unit: DisplayUnit;
  full: boolean;
  onChange: (patch: Partial<Item>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onDetails: () => void;
}) {
  const locked = item.locked;
  const turn = (by: number) => onChange({ rotation_deg: (((Math.round(item.rotation_deg / 90) * 90 + by) % 360) + 360) % 360 });
  const wallSpot = locked ? null : nearestWallSpot(item, room);
  const atWall = wallSpot !== null && wallSpot.x_mm === item.x_mm && wallSpot.y_mm === item.y_mm
    && wallSpot.rotation_deg === item.rotation_deg;
  return (
    <div role="toolbar" aria-label={`${item.name} actions`} data-testid="selection-bar"
      className="veil pointer-events-auto flex max-w-full animate-rise items-center gap-0.5 overflow-x-auto rounded-lg p-1 [scrollbar-width:none] lg:overflow-visible">
      <div className="min-w-0 px-2.5 leading-tight">
        <p className="max-w-44 truncate text-sm font-semibold">{item.name}</p>
        <p className="figures text-xs whitespace-nowrap text-muted">
          {formatLength(item.width_mm, unit)} × {formatLength(item.depth_mm, unit)} {unit}
          {item.rotation_deg ? `, turned ${Math.round(item.rotation_deg)}°` : ""}
        </p>
      </div>
      <span aria-hidden className="mx-0.5 h-7 w-px shrink-0 bg-ink/12" />
      <Action label="Turn 90° left" disabled={locked} onClick={() => turn(-90)}><RotateLeftIcon size={18} /></Action>
      <Action label="Turn 90° right" disabled={locked} onClick={() => turn(90)}><RotateRightIcon size={18} /></Action>
      <Action label="Back against the nearest wall" disabled={locked || !wallSpot || atWall}
        onClick={() => wallSpot && onChange(wallSpot)}>
        <PinIcon size={18} />
      </Action>
      <Action label="Duplicate piece" disabled={full} onClick={onDuplicate}><CopyIcon size={18} /></Action>
      {/* A toggle: the name stays put and aria-pressed says whether it's on. */}
      <button type="button" className="tool" aria-label="Lock"
        aria-pressed={locked} data-tip={locked ? "Locked: click to unlock (L)" : "Lock in place (L)"}
        data-tip-side="top" onClick={() => onChange({ locked: !locked })}>
        <LockIcon size={18} />
      </button>
      <Action label="Details" onClick={onDetails}><DetailsIcon size={18} /></Action>
      <span aria-hidden className="mx-0.5 h-7 w-px shrink-0 bg-ink/12" />
      <button type="button" className="tool text-conflict hover:bg-conflict-wash hover:text-conflict"
        aria-label="Remove piece" data-tip="Remove from room" data-tip-side="top" onClick={onRemove}>
        <TrashIcon size={18} />
      </button>
    </div>
  );
}

function Action({ label, disabled, onClick, children }: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="tool" aria-label={label} data-tip={label} data-tip-side="top"
      disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
