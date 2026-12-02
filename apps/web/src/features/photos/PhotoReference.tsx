"use client";

import { useEffect, useState } from "react";

import { api, photoUrl, type Photo } from "@/lib/api";
import { wallLetter } from "@/lib/scene/openings";

/**
 * The room's photos beside the room builder, to trace the room from them.
 * Looking only: photos never set a size.
 */
export function PhotoReference({ projectId }: { projectId: string }) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.photos(projectId).then(
      (found) => {
        if (active) setPhotos(found.filter((photo) => photo.status === "ready"));
      },
      () => {
        if (active) setPhotos([]);
      },
    );
    return () => {
      active = false;
    };
  }, [projectId]);

  if (!photos) return null;
  if (photos.length === 0) {
    return (
      <p className="text-xs text-muted">
        Add photos in the Room tab to see them here while you trace the walls.
      </p>
    );
  }
  const photo = photos.find((p) => p.id === chosen) ?? photos[0]!;
  return (
    <section aria-labelledby="photo-reference-title" className="space-y-2" data-testid="photo-reference">
      <h2 id="photo-reference-title" className="section-title">Your photos</h2>
      <a href={photoUrl(projectId, photo.id, "full")} target="_blank" rel="noreferrer"
        className="block overflow-hidden rounded-xs border border-line">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image */}
        <img src={photoUrl(projectId, photo.id, "full")} alt="Room photo, open full size in a new tab"
          className="w-full bg-ink/5 object-contain" />
      </a>
      <p className="text-xs text-muted">
        {photo.walls.length > 0
          ? `Shows wall${photo.walls.length === 1 ? "" : "s"} ${photo.walls.map(wallLetter).join(", ")}.`
          : "Trace what you see; type the lengths you measure."}
      </p>
      {photos.length > 1 && (
        <div role="radiogroup" aria-label="Photo to show" className="grid grid-cols-4 gap-1">
          {photos.map((p, index) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === photo.id}
              aria-label={`Photo ${index + 1}`} onClick={() => setChosen(p.id)}
              className={`aspect-square overflow-hidden rounded-xs border-2 ${p.id === photo.id ? "border-accent" : "border-transparent"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image */}
              <img src={photoUrl(projectId, p.id, "thumbnail")} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
