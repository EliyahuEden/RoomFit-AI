import type { ItemKind } from "@/lib/scene/types";

/**
 * The architect's plan symbol for a piece of furniture, drawn inside its
 * footprint: pillows and a turned-down cover on a bed, cushions and arms on a
 * sofa, a hanging rail in a wardrobe, a fringe on a rug. Only marks that every
 * piece of that kind has, so nothing is invented about the real furniture.
 *
 * Local coordinates: centred on the piece, x along its width, y along its
 * depth, the front at +y (where the plan's front line is). Units are mm.
 */
export function PlanSymbol({ kind, width, depth, line }: {
  kind: ItemKind | string;
  width: number;
  depth: number;
  /** Stroke width: screen pixels on a plan with non-scaling strokes, else drawing units. */
  line: number;
}) {
  const w = width;
  const d = depth;
  // Too small to read a symbol: the outline alone says enough.
  if (Math.min(w, d) < 180) return null;
  const left = -w / 2;
  const back = -d / 2;
  const front = d / 2;
  const right = w / 2;
  const stroke = { stroke: "var(--color-ink)", strokeOpacity: 0.32, strokeWidth: line, fill: "none" } as const;
  const soft = { ...stroke, strokeOpacity: 0.22 };

  switch (kind) {
    case "bed": {
      const head = Math.min(d * 0.05, 70);
      const gap = Math.min(w * 0.05, 70);
      const twin = w >= 1150;
      const pillowD = Math.min(d * 0.15, 420);
      const pillowW = twin ? (w - gap * 3) / 2 : w - gap * 2;
      const pillowTop = back + head + gap * 0.8;
      const fold = back + head + pillowD + gap * 2.2;
      const corner = Math.min(w * 0.22, d * 0.2, 380);
      return (
        <g data-symbol="bed" aria-hidden>
          <rect x={left} y={back} width={w} height={head} {...stroke} fill="var(--color-ink)" fillOpacity={0.12} />
          {Array.from({ length: twin ? 2 : 1 }, (_, i) => (
            <rect key={i} x={left + gap + i * (pillowW + gap)} y={pillowTop} width={pillowW} height={pillowD}
              rx={Math.min(pillowD, pillowW) * 0.28} {...stroke} fill="var(--color-sheet)" fillOpacity={0.55} />
          ))}
          <line x1={left} y1={fold} x2={right} y2={fold} {...stroke} />
          <path d={`M ${right - corner} ${front} L ${right} ${front - corner}`} {...stroke} />
        </g>
      );
    }
    case "sofa": {
      const backD = Math.min(d * 0.24, 230);
      const arm = Math.min(w * 0.11, 200);
      const seats = w >= 1900 ? 3 : w >= 1100 ? 2 : 1;
      const seatW = (w - arm * 2) / seats;
      return (
        <g data-symbol="sofa" aria-hidden>
          <rect x={left} y={back} width={w} height={backD} {...stroke} fill="var(--color-ink)" fillOpacity={0.1} />
          <rect x={left} y={back} width={arm} height={d} {...stroke} fill="var(--color-ink)" fillOpacity={0.1} />
          <rect x={right - arm} y={back} width={arm} height={d} {...stroke} fill="var(--color-ink)" fillOpacity={0.1} />
          {Array.from({ length: seats - 1 }, (_, i) => (
            <line key={i} x1={left + arm + seatW * (i + 1)} y1={back + backD} x2={left + arm + seatW * (i + 1)}
              y2={front - d * 0.06} {...stroke} />
          ))}
        </g>
      );
    }
    case "chair": {
      const backD = Math.min(d * 0.2, 110);
      const inset = Math.min(w, d) * 0.12;
      return (
        <g data-symbol="chair" aria-hidden>
          <rect x={left + inset * 0.5} y={back} width={w - inset} height={backD} rx={backD * 0.4} {...stroke}
            fill="var(--color-ink)" fillOpacity={0.12} />
          <rect x={left + inset} y={back + backD + inset * 0.4} width={w - inset * 2}
            height={d - backD - inset * 1.4} rx={Math.min(w, d) * 0.12} {...stroke} />
        </g>
      );
    }
    case "wardrobe": {
      // The hanging rail along the length, with hangers on it.
      const inset = Math.min(w * 0.06, 80);
      const reach = Math.min(d * 0.3, 190);
      const count = Math.max(2, Math.floor((w - inset * 2) / 130));
      const step = (w - inset * 2) / count;
      return (
        <g data-symbol="wardrobe" aria-hidden>
          <line x1={left + inset} y1={0} x2={right - inset} y2={0} {...stroke} />
          {Array.from({ length: count - 1 }, (_, i) => {
            const x = left + inset + step * (i + 1);
            return <line key={i} x1={x - reach * 0.35} y1={-reach} x2={x + reach * 0.35} y2={reach} {...soft} />;
          })}
        </g>
      );
    }
    case "desk":
    case "table": {
      const inset = Math.min(w, d) * 0.07;
      return (
        <g data-symbol={kind} aria-hidden>
          <rect x={left + inset} y={back + inset} width={w - inset * 2} height={d - inset * 2}
            rx={Math.min(w, d) * 0.04} {...soft} />
        </g>
      );
    }
    case "storage": {
      const inset = Math.min(w, d) * 0.07;
      return (
        <g data-symbol="storage" aria-hidden>
          <rect x={left + inset} y={back + inset} width={w - inset * 2} height={d - inset * 2} {...soft} />
          <line x1={left + inset} y1={front - inset} x2={right - inset} y2={back + inset} {...soft} />
        </g>
      );
    }
    case "rug": {
      // A woven border and a fringe on the two short ends.
      const inset = Math.min(w, d) * 0.07;
      const along = w >= d;
      const ends = along ? d : w;
      const count = Math.max(4, Math.floor(ends / 45));
      const tick = Math.min(Math.min(w, d) * 0.04, 45);
      const ticks = Array.from({ length: count + 1 }, (_, i) => -ends / 2 + (ends * i) / count);
      return (
        <g data-symbol="rug" aria-hidden>
          <rect x={left + inset} y={back + inset} width={w - inset * 2} height={d - inset * 2}
            strokeDasharray="5 4" {...soft} />
          {ticks.map((t, i) =>
            along ? (
              <g key={i}>
                <line x1={left} y1={t} x2={left + tick} y2={t} {...soft} />
                <line x1={right - tick} y1={t} x2={right} y2={t} {...soft} />
              </g>
            ) : (
              <g key={i}>
                <line x1={t} y1={back} x2={t} y2={back + tick} {...soft} />
                <line x1={t} y1={front - tick} x2={t} y2={front} {...soft} />
              </g>
            ),
          )}
        </g>
      );
    }
    default:
      return null;
  }
}

/**
 * Kinds that need no front line: the symbol shows which way a bed, sofa or
 * chair faces, and a rug has no front to show.
 */
export const FACING_SYMBOLS = new Set<string>(["bed", "sofa", "chair", "rug"]);

/** Centre, turn and size of a footprint given as its four corners (back-left, back-right, front-right, front-left). */
export function placementOf(corners: [number, number][]) {
  const [c0, c1, , c3] = corners as [[number, number], [number, number], [number, number], [number, number]];
  const x = (corners.reduce((sum, c) => sum + c[0], 0)) / corners.length;
  const y = (corners.reduce((sum, c) => sum + c[1], 0)) / corners.length;
  return {
    x,
    y,
    deg: (Math.atan2(c1[1] - c0[1], c1[0] - c0[0]) * 180) / Math.PI,
    width: Math.hypot(c1[0] - c0[0], c1[1] - c0[1]),
    depth: Math.hypot(c3[0] - c0[0], c3[1] - c0[1]),
  };
}
