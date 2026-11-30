"use client";

import { useRef, useState, type ReactNode } from "react";

const MIN = 20;
const MAX = 80;
const STEP = 5;

/**
 * Two panes with a draggable, keyboard-operable divider (WAI-ARIA window
 * splitter). `horizontal` puts the panes side by side.
 */
export function SplitPane({
  horizontal,
  first,
  second,
  label,
}: {
  horizontal: boolean;
  first: ReactNode;
  second: ReactNode;
  label: string;
}) {
  const [percent, setPercent] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);

  const clamp = (value: number) => Math.min(MAX, Math.max(MIN, Math.round(value)));

  const fromPointer = (event: React.PointerEvent) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = horizontal
      ? (event.clientX - rect.left) / rect.width
      : (event.clientY - rect.top) / rect.height;
    setPercent(clamp(ratio * 100));
  };

  const template = `minmax(0, ${percent}fr) auto minmax(0, ${100 - percent}fr)`;

  return (
    <div
      ref={box}
      className="grid h-full min-h-0"
      style={horizontal ? { gridTemplateColumns: template } : { gridTemplateRows: template }}
    >
      <div className="relative min-h-0 min-w-0">{first}</div>
      <div
        role="separator"
        aria-label={label}
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={percent}
        tabIndex={0}
        onPointerDown={(event) => {
          dragging.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (dragging.current === event.pointerId) fromPointer(event);
        }}
        onPointerUp={() => {
          dragging.current = null;
        }}
        onDoubleClick={() => setPercent(50)}
        onKeyDown={(event) => {
          const less = horizontal ? "ArrowLeft" : "ArrowUp";
          const more = horizontal ? "ArrowRight" : "ArrowDown";
          if (event.key === less) setPercent((p) => clamp(p - STEP));
          else if (event.key === more) setPercent((p) => clamp(p + STEP));
          else if (event.key === "Home") setPercent(MIN);
          else if (event.key === "End") setPercent(MAX);
          else if (event.key === "Enter") setPercent(50);
          else return;
          event.preventDefault();
        }}
        className={`group relative flex touch-none items-center justify-center bg-line transition-colors duration-150 hover:bg-olive focus-visible:bg-accent ${
          horizontal ? "w-px cursor-col-resize" : "h-px cursor-row-resize"
        }`}
      >
        {/* A wider invisible hit area around the 1 px line. */}
        <span className={`absolute ${horizontal ? "inset-y-0 -inset-x-2" : "inset-x-0 -inset-y-2"}`} />
        <span className={`relative rounded-full bg-sheet shadow-float ring-1 ring-line ${
          horizontal ? "h-8 w-1.5" : "h-1.5 w-8"
        }`} />
      </div>
      <div className="relative min-h-0 min-w-0">{second}</div>
    </div>
  );
}
