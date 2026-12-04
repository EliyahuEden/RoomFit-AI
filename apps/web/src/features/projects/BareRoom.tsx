"use client";

import { useState, type PointerEvent } from "react";

import { BARE_ROOM } from "./bareRoomGeometry";

/** The figure's 2:1 view: one world millimetre-unit along x and along y, on screen. */
const EX = [1.25857, 0.62929] as const;
const EY = [-1.25857, 0.62929] as const;
const ORIGIN = [191.19, 137.55] as const;
const MAT = 14;
const FLOOR = { w: 8 * MAT, d: 7 * MAT };
const REST = [77, 49] as const;
const FOOT = { w: 38, d: 24 };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * An empty room in the Hairline style: two walls, a window, a door gap and a
 * floor of mats, with nothing in it. A footprint lies where a first piece could
 * stand; the pointer moves it across the floor, snapped to the mats. Drawn for
 * the empty gallery, so it is decoration: the heading beside it says the rest.
 */
export function BareRoom({ className = "" }: { className?: string }) {
  const [at, setAt] = useState<readonly [number, number]>(REST);

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    // Back onto the floor, which never moves, so the answer can't pull the floor from under the pointer.
    const a = (point.x - ORIGIN[0]) / EX[0];
    const b = (point.y - ORIGIN[1]) / EX[1];
    const x = (a + b) / 2;
    const y = (b - a) / 2;
    if (x < 0 || x > FLOOR.w || y < 0 || y > FLOOR.d) return setAt(REST);
    const i = clamp(Math.floor(x / MAT), 0, 7);
    const j = clamp(Math.floor(y / MAT), 0, 6);
    setAt([clamp((i + 0.5) * MAT, 21, FLOOR.w - 21), clamp((j + 1) * MAT, MAT, FLOOR.d - MAT)]);
  };

  const dx = at[0] - REST[0];
  const dy = at[1] - REST[1];
  const shiftX = dx * EX[0] + dy * EY[0];
  const shiftY = dx * EX[1] + dy * EY[1];

  return (
    <svg viewBox="52 48 296 238" className={`hairline ${className}`} aria-hidden
      onPointerMove={move} onPointerLeave={() => setAt(REST)}>
      {BARE_ROOM.shapes.map(([kind, d], index) => (
        <path key={index} d={d} className={kind === 0 ? "hl-sil" : "hl-crease"} />
      ))}
      {BARE_ROOM.dots.map(([i, j, cx, cy]) => {
        const covered = Math.abs((i + 0.5) * MAT - at[0]) < FOOT.w / 2 && Math.abs((j + 0.5) * MAT - at[1]) < FOOT.d / 2;
        return <ellipse key={`${i}-${j}`} cx={cx} cy={cy} rx={1.25} ry={0.62} className={covered ? "hl-dot-on" : "hl-dot"} />;
      })}
      <path d={BARE_ROOM.foot} className="hl-hi"
        style={{ transform: `translate(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px)` }} />
    </svg>
  );
}
