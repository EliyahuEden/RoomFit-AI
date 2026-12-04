import { ITEM_FILLS } from "@/features/studio/colors";
import { PlanSymbol, placementOf } from "@/features/studio/PlanSymbol";
import type { ItemKind } from "@/lib/scene/types";

export type ThumbnailPlan = {
  outline: [number, number][];
  items: { kind: string; corners: [number, number][] }[];
  /** Doors and windows as stretches of wall, when known. */
  openings?: { kind: "door" | "window"; from: [number, number]; to: [number, number] }[];
};

const points = (corners: [number, number][]) => corners.map(([x, y]) => `${x},${y}`).join(" ");

/** A small, exact drawing of a room: the real outline and footprints, nothing invented. */
export function PlanThumbnail({ plan, label }: { plan: ThumbnailPlan; label: string }) {
  const all = [...plan.outline, ...plan.items.flatMap((item) => item.corners)];
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX;
  const height = Math.max(...ys) - minY;
  const pad = Math.max(width, height) * 0.08;
  const stroke = Math.max(width, height) / 160;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${minX - pad} ${minY - pad} ${width + 2 * pad} ${height + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full"
    >
      <polygon points={points(plan.outline)} fill="var(--color-straw-light)" stroke="var(--color-band)"
        strokeWidth={stroke * 2} strokeLinejoin="miter" />
      {plan.openings?.map((opening, index) => (
        <line key={`o${index}`} x1={opening.from[0]} y1={opening.from[1]} x2={opening.to[0]}
          y2={opening.to[1]} strokeWidth={stroke * 4} strokeLinecap="butt"
          stroke={opening.kind === "door" ? "var(--color-wood)" : "#a9c3cf"} />
      ))}
      {plan.items.map((item, index) => {
        const at = placementOf(item.corners);
        return (
          <g key={index}>
            <polygon points={points(item.corners)}
              fill={ITEM_FILLS[item.kind as ItemKind] ?? ITEM_FILLS.other}
              stroke="var(--color-muted)" strokeWidth={stroke * 0.6} />
            <g transform={`translate(${at.x} ${at.y}) rotate(${at.deg})`}>
              <PlanSymbol kind={item.kind} width={at.width} depth={at.depth} line={stroke * 0.5} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
