"use client";

import { useState, type Dispatch } from "react";

import { PhotoTools, SurfaceSwatch, type PhotoToolMode } from "@/features/photos/PhotoTools";
import type { Photo } from "@/lib/api";
import type { Action } from "@/lib/scene/store";
import type { Room, Scene } from "@/lib/scene/types";
import { withUnit } from "@/lib/scene/units";

type Part = "walls" | "floor";
type SurfaceLook = NonNullable<NonNullable<Room["look"]>[Part]>;
const PARTS: { part: Part; label: string; fallback: string }[] = [
  { part: "walls", label: "Walls", fallback: "#f3eee5" },
  { part: "floor", label: "Floor", fallback: "#b48a62" },
];
const MAX_SWATCHES = 8;

/** The main colours of the room's photos, most common first, without repeats. */
export function photoSwatches(photos: Photo[]): string[] {
  const seen = new Set<string>();
  const all = photos
    .filter((p) => p.status === "ready")
    .flatMap((p) => p.colours)
    .sort((a, b) => b.share - a.share);
  for (const colour of all) {
    seen.add(colour.hex.toLowerCase());
    if (seen.size >= MAX_SWATCHES) break;
  }
  return [...seen];
}

/**
 * How the walls and floor look in 3D: a colour, or a repeating texture made
 * from a patch of one of the room's photos. Only the views read this.
 */
export function RoomLook({ projectId, scene, photos, dispatch }: {
  projectId: string;
  scene: Scene;
  /** The room's photos, as the photos panel last loaded them. */
  photos: Photo[];
  dispatch: Dispatch<Action>;
}) {
  const [tool, setTool] = useState<{ part: Part; mode: PhotoToolMode } | null>(null);
  const look = scene.room.look;

  const set = (part: Part, surface: SurfaceLook | null) => {
    const next = { walls: look?.walls ?? null, floor: look?.floor ?? null, [part]: surface };
    dispatch({ type: "setRoomLook", look: next.walls || next.floor ? next : null });
  };
  const swatches = photoSwatches(photos);
  const hasPhotos = photos.some((p) => p.status === "ready");

  return (
    <section aria-labelledby="room-look-title" className="space-y-3">
      <h2 id="room-look-title" className="section-title">Colours and surfaces</h2>
      <p className="text-xs text-muted">
        How the walls and floor look in 3D. Take them from your photos, or choose your own.
      </p>
      {PARTS.map(({ part, label, fallback }) => {
        const surface = look?.[part] ?? null;
        const colour = surface?.color ?? fallback;
        return (
          <div key={part} className="space-y-1.5 rounded-xs border border-line bg-sheet p-2.5" role="group"
            aria-label={label} data-testid={`look-${part}`}>
            <div className="flex items-center gap-2">
              {surface?.texture_id ? (
                <SurfaceSwatch projectId={projectId} surfaceId={surface.texture_id} label={`${label} texture`} />
              ) : (
                <label className="relative h-8 w-8 shrink-0 cursor-pointer overflow-hidden rounded-xs border border-line"
                  style={{ background: colour }}>
                  <span className="sr-only">{label} colour</span>
                  <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={colour}
                    onChange={(event) => set(part, { color: event.target.value.toLowerCase(), texture_id: null, tile_width_mm: null, tile_height_mm: null })} />
                </label>
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{label}</p>
                <p className="truncate text-xs text-muted">
                  {surface?.texture_id && surface.tile_width_mm && surface.tile_height_mm
                    ? `Texture from a photo, repeats every ${withUnit(surface.tile_width_mm, scene.display_unit)} × ${withUnit(surface.tile_height_mm, scene.display_unit)}`
                    : surface?.color
                      ? surface.color
                      : "Built-in finish"}
                </p>
              </div>
              {surface && (
                <button type="button" className="text-xs text-muted underline underline-offset-2"
                  onClick={() => set(part, null)}>
                  Reset
                </button>
              )}
            </div>
            {swatches.length > 0 && (
              <div className="flex flex-wrap gap-1" aria-label={`Colours from your photos for the ${part}`}>
                {swatches.map((hex) => (
                  <button key={hex} type="button" className="h-5 w-5 rounded-full border border-line"
                    style={{ background: hex }} aria-label={`${label}: use ${hex}`}
                    aria-pressed={surface?.color === hex && !surface.texture_id}
                    onClick={() => set(part, { color: hex, texture_id: null, tile_width_mm: null, tile_height_mm: null })} />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn min-h-8 px-2.5 text-xs" disabled={!hasPhotos}
                onClick={() => setTool({ part, mode: { kind: "colour" } })}>
                Pick from a photo
              </button>
              <button type="button" className="btn min-h-8 px-2.5 text-xs" disabled={!hasPhotos}
                onClick={() => setTool({ part, mode: { kind: "surface" } })}>
                Texture from a photo
              </button>
            </div>
          </div>
        );
      })}
      {!hasPhotos && <p className="text-xs text-muted">Add photos of the room to take colours and textures from them.</p>}
      <PhotoTools projectId={projectId} photos={photos} mode={tool?.mode ?? null}
        target={tool?.part ?? "floor"} unit={scene.display_unit}
        onColour={(hex) => tool && set(tool.part, { color: hex, texture_id: null, tile_width_mm: null, tile_height_mm: null })}
        onSurface={(made) => tool && set(tool.part, {
          color: made.color, texture_id: made.id, tile_width_mm: made.tile_width_mm, tile_height_mm: made.tile_height_mm,
        })}
        onClose={() => setTool(null)} />
    </section>
  );
}
