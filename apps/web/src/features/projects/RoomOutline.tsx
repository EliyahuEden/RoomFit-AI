import { boundsOf, walls, type Corner } from "@/lib/scene/footprint";
import type { DisplayUnit, Point } from "@/lib/scene/types";
import { formatLength } from "@/lib/scene/units";

export function RoomOutline({ outline, unit }: { outline: Point[] | null; unit: DisplayUnit }) {
  if (!outline) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-md border border-dashed border-ink/15 bg-straw-light/40 p-6 text-center text-sm text-muted">
        Your room outline appears here as you type its measurements.
      </div>
    );
  }
  const box = boundsOf(outline.map((p): Corner => [p.x_mm, p.y_mm]));
  const size = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const pad = size * 0.18;
  return (
    <svg
      className="plan aspect-square w-full rounded-md bg-straw-light/50"
      viewBox={`${box.minX - pad} ${box.minY - pad} ${box.maxX - box.minX + pad * 2} ${box.maxY - box.minY + pad * 2}`}
      role="img"
      aria-label="Preview of the room outline"
    >
      <polygon
        points={outline.map((p) => `${p.x_mm},${p.y_mm}`).join(" ")}
        className="fill-sheet stroke-ink"
        strokeWidth={2.5}
      />
      {walls({ vertices: outline }).map((wall, index) => {
        const x = (wall.a.x_mm + wall.b.x_mm) / 2 - wall.inward[0] * size * 0.08;
        const y = (wall.a.y_mm + wall.b.y_mm) / 2 - wall.inward[1] * size * 0.08;
        const vertical = wall.a.x_mm === wall.b.x_mm;
        return (
          <text
            key={index}
            x={x}
            y={y}
            className="fill-muted"
            fontSize={size * 0.055}
            textAnchor="middle"
            dominantBaseline="central"
            transform={vertical ? `rotate(-90 ${x} ${y})` : undefined}
          >
            {formatLength(wall.lengthMm, unit)}
          </text>
        );
      })}
    </svg>
  );
}
