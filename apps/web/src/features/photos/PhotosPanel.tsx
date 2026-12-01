"use client";

import { useEffect, useRef, useState } from "react";

import { CameraIcon, CautionIcon, TrashIcon } from "@/components/icons";
import { api, messageOf, photoUrl, type Photo, type PhotoType } from "@/lib/api";

const TYPES: PhotoType[] = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 15 * 1024 * 1024;
const POLL_MS = 1500;

const NOTES: Record<string, string> = {
  low_resolution: "Low resolution: details may be hard to see.",
  too_dark: "Quite dark: turn the lights on or open the curtains.",
  too_bright: "Very bright: avoid shooting into a window.",
};

/**
 * Reference photos of the room, private to the owner. They are for looking at
 * while measuring: nothing is measured from them.
 */
export function PhotosPanel({ projectId }: { projectId: string }) {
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
        For reference while you measure. Only you can see them, and location and camera details
        are removed. Sizes always come from your measurements, never from photos.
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
      <PhotoViewer projectId={projectId} photo={viewing} onClose={() => setViewing(null)}
        onRemove={(photo) => void remove(photo)} />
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
        className="relative block aspect-square w-full overflow-hidden rounded-md bg-wash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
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
      <div className="flex aspect-square items-center justify-center rounded-md bg-wash p-1 text-center text-[11px] text-muted"
        role="status">
        Preparing…
      </div>
    );
  }
  return (
    <div className="flex aspect-square flex-col justify-between rounded-md bg-conflict-wash p-1.5 text-[11px] text-conflict">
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
  onClose,
  onRemove,
}: {
  projectId: string;
  photo: Photo | null;
  onClose: () => void;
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
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(64rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-sheet p-0 text-ink shadow-float backdrop:bg-ink/50">
      {photo && (
        <div className="flex flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image */}
          <img src={photoUrl(projectId, photo.id, "full")} alt="Room photo"
            width={photo.width ?? undefined} height={photo.height ?? undefined}
            className="h-auto max-h-[calc(100dvh-7rem)] w-full bg-ink/5 object-contain" />
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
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
