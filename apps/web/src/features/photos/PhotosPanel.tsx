"use client";

import { useEffect, useRef, useState } from "react";

import { CameraIcon, CautionIcon, TrashIcon } from "@/components/icons";
import { api, messageOf, photoUrl, type Photo, type PhotoType } from "@/lib/api";
import { wallLetter } from "@/lib/scene/openings";
import type { Room } from "@/lib/scene/types";

import { RoomSuggestion } from "./RoomSuggestion";

const TYPES: PhotoType[] = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 15 * 1024 * 1024;
const POLL_MS = 1500;

const NOTES: Record<string, string> = {
  low_resolution: "Low resolution: details may be hard to see.",
  too_dark: "Quite dark: turn the lights on or open the curtains.",
  too_bright: "Very bright: avoid shooting into a window.",
  blurry: "Looks blurry: hold the phone still, or tap the screen to focus.",
};

/** Walls no ready photo is tagged with. Only meaningful once some are tagged. */
export function wallsWithoutPhoto(photos: Photo[], wallCount: number): number[] {
  const shown = new Set(photos.filter((p) => p.status === "ready").flatMap((p) => p.walls));
  return Array.from({ length: wallCount }, (_, i) => i).filter((i) => !shown.has(i));
}

const listOf = (letters: string[]) =>
  letters.length <= 1 ? letters.join("") : `${letters.slice(0, -1).join(", ")} and ${letters.at(-1)}`;

/**
 * Reference photos of the room, private to the owner. They are for looking at
 * while measuring and tracing: photos never set sizes on their own.
 */
export function PhotosPanel({ projectId, room, onSuggestedRoom, onPhotos }: {
  projectId: string;
  room: Room;
  /** Opens a suggested room in the room builder (Stage B). */
  onSuggestedRoom?: (room: Room, notes: string[]) => void;
  /** Told whenever the list of photos changes, for the room's colours and surfaces. */
  onPhotos?: (photos: Photo[]) => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [refresh, setRefresh] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const reload = () => setRefresh((n) => n + 1);

  useEffect(() => {
    let active = true;
    api.photos(projectId).then(
      (found) => {
        if (active) setPhotos(found);
      },
      (error) => {
        if (active) setProblem(messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, refresh]);

  useEffect(() => {
    if (photos) onPhotos?.(photos);
  }, [photos, onPhotos]);

  // Photos are cleaned in the background; check back until none is pending.
  const pending = photos?.some((photo) => photo.status === "processing") ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setRefresh((n) => n + 1), POLL_MS);
    return () => clearInterval(timer);
  }, [pending]);

  const upload = async (files: FileList) => {
    setProblem(null);
    for (const file of Array.from(files)) {
      if (!TYPES.includes(file.type as PhotoType)) {
        setProblem(`${file.name}: use a JPEG, PNG or WebP photo.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        setProblem(`${file.name}: photos must be under 15 MB.`);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        await api.uploadPhoto(projectId, file, file.type as PhotoType);
      } catch (error) {
        setProblem(`${file.name}: ${messageOf(error)}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    reload();
  };

  const tag = async (photo: Photo, walls: number[]) => {
    setProblem(null);
    try {
      const updated = await api.setPhotoWalls(projectId, photo.id, walls);
      setPhotos((now) => now?.map((p) => (p.id === updated.id ? updated : p)) ?? null);
      setViewing(updated);
    } catch (error) {
      setProblem(messageOf(error));
    }
  };

  const wallCount = room.vertices.length;
  const ready = photos?.filter((p) => p.status === "ready") ?? [];
  const anyTagged = ready.some((p) => p.walls.length > 0);
  const missing = wallsWithoutPhoto(ready, wallCount).map(wallLetter);

  const remove = async (photo: Photo) => {
    setProblem(null);
    try {
      await api.deletePhoto(projectId, photo.id);
      setViewing(null);
      reload();
    } catch (error) {
      setProblem(messageOf(error));
    }
  };

  return (
    <section aria-labelledby="photos-title" className="space-y-2">
      <h2 id="photos-title" className="section-title">
        Photos
      </h2>
      <p className="text-xs text-muted">
        For reference while you measure and trace the room. People you invite to the room can
        see them too; location and camera details are removed. Sizes always come from your
        measurements, never from photos alone.
      </p>
      <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden
        aria-label="Choose room photos"
        onChange={(event) => {
          if (event.target.files?.length) void upload(event.target.files);
          event.target.value = "";
        }} />
      <button type="button" className="btn w-full" disabled={uploading > 0}
        onClick={() => input.current?.click()}>
        <CameraIcon /> {uploading > 0 ? "Uploading…" : "Add photos"}
      </button>
      {problem && (
        <p role="alert" className="text-xs text-conflict">
          {problem}
        </p>
      )}
      {photos && photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5" data-testid="photo-list">
          {photos.map((photo) => (
            <li key={photo.id} data-status={photo.status}>
              <PhotoTile projectId={projectId} photo={photo} onOpen={() => setViewing(photo)}
                onRemove={() => void remove(photo)} />
            </li>
          ))}
        </ul>
      )}
      {photos?.length === 0 && (
        <p className="text-xs text-muted">
          Corners and walls with doors or windows are the most useful to have.
        </p>
      )}
      {ready.length > 0 && (
        <p className="text-xs text-muted" data-testid="photo-coverage">
          {!anyTagged
            ? "Open a photo to note which walls it shows, to see which walls still need one."
            : missing.length === 0
              ? "Every wall is in at least one photo."
              : `No photo yet of wall${missing.length === 1 ? "" : "s"} ${listOf(missing)}.`}
        </p>
      )}
      <PhotoViewer projectId={projectId} photo={viewing} wallCount={wallCount}
        onClose={() => setViewing(null)} onTag={(photo, walls) => void tag(photo, walls)}
        onRemove={(photo) => void remove(photo)} />
      <RoomSuggestion projectId={projectId} photos={photos ?? []} onOpen={onSuggestedRoom} />
    </section>
  );
}

function PhotoTile({
  projectId,
  photo,
  onOpen,
  onRemove,
}: {
  projectId: string;
  photo: Photo;
  onOpen: () => void;
  onRemove: () => void;
}) {
  if (photo.status === "ready") {
    return (
      <button type="button" onClick={onOpen}
        className="relative block aspect-square w-full overflow-hidden rounded-xs bg-wash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image */}
        <img src={photoUrl(projectId, photo.id, "thumbnail")} alt="Room photo, open larger"
          className="h-full w-full object-cover" />
        {photo.notes.length > 0 && (
          <span className="absolute end-1 bottom-1 rounded-full bg-sheet/90 p-0.5 text-caution">
            <CautionIcon size={12} label="Has a quality hint" />
          </span>
        )}
      </button>
    );
  }
  if (photo.status === "processing") {
    return (
      <div className="flex aspect-square items-center justify-center rounded-xs bg-wash p-1 text-center text-[11px] text-muted"
        role="status">
        Preparing…
      </div>
    );
  }
  return (
    <div className="flex aspect-square flex-col justify-between rounded-xs bg-conflict-wash p-1.5 text-[11px] text-conflict">
      <span>{photo.failure ?? "Couldn’t be processed."}</span>
      <button type="button" className="self-end" onClick={onRemove}>
        <TrashIcon size={14} label="Remove this photo" />
      </button>
    </div>
  );
}

function PhotoViewer({
  projectId,
  photo,
  wallCount,
  onClose,
  onTag,
  onRemove,
}: {
  projectId: string;
  photo: Photo | null;
  wallCount: number;
  onClose: () => void;
  onTag: (photo: Photo, walls: number[]) => void;
  onRemove: (photo: Photo) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (photo && !dialog.open) dialog.showModal();
    if (!photo && dialog.open) dialog.close();
  }, [photo]);

  return (
    <dialog ref={ref} aria-label="Room photo" onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(64rem,calc(100vw-2rem))] overflow-hidden rounded-sm border border-line bg-sheet p-0 text-ink shadow-float backdrop:bg-ink/50">
      {photo && (
        <div className="flex flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image */}
          <img src={photoUrl(projectId, photo.id, "full")} alt="Room photo"
            width={photo.width ?? undefined} height={photo.height ?? undefined}
            className="h-auto max-h-[calc(100dvh-7rem)] w-full bg-ink/5 object-contain" />
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 pt-3 text-xs"
            role="group" aria-label="Walls in this photo">
            <span className="text-muted">Walls in this photo:</span>
            {Array.from({ length: wallCount }, (_, index) => {
              const on = photo.walls.includes(index);
              return (
                <button key={index} type="button" aria-pressed={on}
                  aria-label={`Wall ${wallLetter(index)}`}
                  className={`h-7 min-w-7 rounded-xs border px-1.5 font-semibold ${on ? "border-ink bg-ink text-sheet" : "border-line bg-sheet text-ink"}`}
                  onClick={() => onTag(photo, on ? photo.walls.filter((w) => w !== index) : [...photo.walls, index])}>
                  {wallLetter(index)}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <ul className="me-auto space-y-0.5 text-xs text-muted">
              {photo.notes.map((note) => (
                <li key={note} className="flex items-center gap-1.5 text-caution">
                  <CautionIcon size={12} /> {NOTES[note] ?? note}
                </li>
              ))}
              {photo.notes.length === 0 && <li>{photo.width} × {photo.height} pixels</li>}
            </ul>
            <button type="button" className="btn" onClick={() => onRemove(photo)}>
              <TrashIcon /> Delete photo
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
              Close
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
