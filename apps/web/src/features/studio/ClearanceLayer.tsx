"use client";

import { useMemo } from "react";

import { band, clearanceGrid, type Band } from "@/lib/scene/clearance";
import type { Scene } from "@/lib/scene/types";

/** Red where a walkway would be too narrow, amber where it is close, a hint of green where open. */
const COLOURS: Record<Band, [number, number, number, number] | null> = {
  blocked: null,
  tight: [196, 85, 58, 110],
  narrow: [201, 150, 47, 90],
  open: [85, 99, 74, 28],
};

export const DEFAULT_WALKWAY_MM = 600;

/**
 * The clearance map under the furniture: one small image, recomputed when the
 * room, furniture or walkway width changes. A drawing aid; the fit check decides.
 */
export function ClearanceLayer({ scene }: { scene: Scene }) {
  const walkway = scene.rules.walkway_width_mm ?? DEFAULT_WALKWAY_MM;
  const image = useMemo(() => {
    const grid = clearanceGrid(scene);
    const canvas = document.createElement("canvas");
    canvas.width = grid.cols;
    canvas.height = grid.rows;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const pixels = context.createImageData(grid.cols, grid.rows);
    grid.gaps.forEach((gap, index) => {
      const colour = gap < 0 ? null : COLOURS[band(gap, walkway)];
      if (colour) pixels.data.set(colour, index * 4);
    });
    context.putImageData(pixels, 0, 0);
    return { href: canvas.toDataURL("image/png"), grid };
    // Only what affects the map: not names, colours or selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.room, scene.items, scene.obstacles, walkway]);

  if (!image) return null;
  const { grid } = image;
  return (
    <image href={image.href} x={grid.originX} y={grid.originY}
      width={grid.cols * grid.cell} height={grid.rows * grid.cell}
      preserveAspectRatio="none" style={{ imageRendering: "pixelated" }}
      className="pointer-events-none" data-testid="clearance-map" aria-hidden="true" />
  );
}

/** The key to the colours, for beside the plan. */
export function ClearanceLegend({ walkwayMm, format }: { walkwayMm: number; format: (mm: number) => string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted" data-testid="clearance-legend">
      <span className="inline-flex items-center gap-1">
        <span className="size-2.5 rounded-sm" style={{ background: "rgb(196 85 58 / 0.6)" }} />
        Under {format(walkwayMm)}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="size-2.5 rounded-sm" style={{ background: "rgb(201 150 47 / 0.55)" }} />
        Under {format(walkwayMm * 1.5)}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="size-2.5 rounded-sm" style={{ background: "rgb(85 99 74 / 0.3)" }} />
        Wider
      </span>
      <span>Free width between furniture and walls. A guide; the fit check decides.</span>
    </p>
  );
}
