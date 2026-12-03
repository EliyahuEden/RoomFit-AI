"use client";

import { useEffect, useRef, useState } from "react";

import { CameraIcon, CautionIcon, CheckIcon, RulerIcon, TrashIcon } from "@/components/icons";
import { api, messageOf, photoUrl, type Photo, type PhotoType } from "@/lib/api";
import { statusOf } from "@/lib/scene/calibrate";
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
 * Reference photos of the room, private to the owner and the people they invite.
 * They are for looking at while measuring and tracing: photos never set sizes on
 * their own. While the room's size is still a guess, the panel lays out the way
 * from photos to a measured room, each step's state read from the real data.
 */
export function PhotosPanel({ projectId, room, onSuggestedRoom, onPhotos, onEditWalls }: {
  projectId: string;
  room: Room;
  /** Opens a suggested room in the room builder (Stage B). */
  onSuggestedRoom?: (room: Room, notes: string[]) => void;
  /** Told whenever the list of photos changes, for the room's colours and surfaces. */
  onPhotos?: (photos: Photo[]) => void;
  /** Opens the room builder, to trace the walls with the photos beside it. */
  onEditWalls?: () => void;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [dropping, setDropping] = useState(false);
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
  const processing = photos?.filter((photo) => photo.status === "processing").length ?? 0;
  const pending = processing > 0;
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

  // Tags apply at once and save one after another, so a quick second tap builds
  // on the first instead of racing it; only the latest answer updates the viewer.
  const tagging = useRef<Promise<void>>(Promise.resolve());
  const tagCount = useRef(0);
  const tag = (photo: Photo, walls: number[]) => {
    setProblem(null);
    setViewing({ ...photo, walls });
    const mine = ++tagCount.current;
    tagging.current = tagging.current.then(async () => {
      try {
        const updated = await api.setPhotoWalls(projectId, photo.id, walls);
        setPhotos((now) => now?.map((p) => (p.id === updated.id ? updated : p)) ?? null);
        if (mine === tagCount.current) setViewing((now) => (now?.id === updated.id ? updated : now));
      } catch (error) {
        setProblem(messageOf(error));
        if (mine === tagCount.current) setViewing((now) => (now?.id === photo.id ? photo : now));
      }
    });
  };

  const wallCount = room.vertices.length;
  const ready = photos?.filter((p) => p.status === "ready") ?? [];
  const failed = photos?.filter((p) => p.status === "failed").length ?? 0;
  const anyTagged = ready.some((p) => p.walls.length > 0);
  const missing = wallsWithoutPhoto(ready, wallCount).map(wallLetter);
  const status = statusOf(room);
  const guided = status !== "measured";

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

  const filesIn = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");

  const addPhotos = (
    <div className="space-y-2">
      <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden
        aria-label="Choose room photos"
        onChange={(event) => {
          if (event.target.files?.length) void upload(event.target.files);
          event.target.value = "";
        }} />
      {/* Photos dropped from the desktop upload like chosen ones. */}
      <div data-dropping={dropping || undefined}
        onDragOver={(event) => {
          if (!filesIn(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDropping(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(event) => {
          if (!filesIn(event)) return;
          event.preventDefault();
          setDropping(false);
          if (event.dataTransfer.files.length) void upload(event.dataTransfer.files);
        }}
        className={`flex rounded-md border border-dashed border-ink/20 bg-paper/60 transition-colors duration-150 data-dropping:border-accent data-dropping:bg-accent-wash ${
          photos?.length ? "items-center gap-3 p-2" : "flex-col items-center gap-2 px-3 py-4 text-center"
        }`}>
        <button type="button" className="btn shrink-0" disabled={uploading > 0}
          onClick={() => input.current?.click()}>
          <CameraIcon /> {uploading > 0 ? `Uploading ${uploading === 1 ? "a photo" : `${uploading} photos`}…` : photos?.length ? "Add more photos" : "Add photos"}
        </button>
        <p className="text-[11px] leading-snug text-muted">
          or drop them here
          {!photos?.length && <span className="block">JPEG, PNG or WebP, up to 15 MB</span>}
        </p>
      </div>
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
      {pending && (
        <p className="text-xs text-muted" role="status">
          Preparing {processing === 1 ? "a photo" : `${processing} photos`}: removing location and camera
          details and checking the light.
        </p>
      )}
      <p className="text-[11px] text-muted">
        People you invite to the room can see them too; location and camera details are removed.
      </p>
    </div>
  );

  const coverage = ready.length > 0 && (
    <p className="text-xs text-muted" data-testid="photo-coverage">
      {!anyTagged
        ? "Open a photo to note which walls it shows, to see which walls still need one."
        : missing.length === 0
          ? "Every wall is in at least one photo."
          : `No photo yet of wall${missing.length === 1 ? "" : "s"} ${listOf(missing)}.`}
    </p>
  );

  const viewer = (
    <PhotoViewer projectId={projectId} photo={viewing} wallCount={wallCount}
      onClose={() => setViewing(null)} onTag={tag}
      onRemove={(photo) => void remove(photo)} />
  );

  if (!guided) {
    // A measured room: photos are reference, and the source of its colours and textures.
    return (
      <section aria-labelledby="photos-title" className="space-y-3">
        <div>
          <h2 id="photos-title" className="section-title">
            Photos
          </h2>
          <p className="mt-1 text-xs text-muted">
            For reference, and to take the room’s colours and textures from. Sizes always come from
            your measurements, never from photos alone.
          </p>
        </div>
        {addPhotos}
        {coverage}
        {photos?.length === 0 && (
          <p className="text-xs text-muted">
            Corners and walls with doors or windows are the most useful to have.
          </p>
        )}
        {viewer}
        <RoomSuggestion projectId={projectId} photos={photos ?? []} onOpen={onSuggestedRoom} quiet />
      </section>
    );
  }

  const done = [
    ready.length > 0,
    anyTagged && missing.length === 0,
    status !== "estimated",
    false,
  ];
  const next = done.indexOf(false);
  const stateOf = (index: number): StepState => (done[index] ? "done" : index === next ? "next" : "later");

  return (
    <section aria-labelledby="photos-title" className="space-y-3">
      <div>
        <h2 id="photos-title" className="section-title">
          From photos to a measured room
        </h2>
        <p className="mt-1 text-xs text-muted">
          Photos help you draw the room. Sizes always come from your measurements, never from
          photos alone.
        </p>
      </div>
      <ol className="space-y-0" data-testid="photo-steps">
        <Step n={1} title="Add photos of the room" state={stateOf(0)}
          detail={ready.length > 0
            ? `${ready.length} photo${ready.length === 1 ? "" : "s"} ready${failed ? `, ${failed} couldn’t be used` : ""}.`
            : "Corners and walls with doors or windows are the most useful to have."}>
          {addPhotos}
        </Step>
        <Step n={2} title="Note which walls each one shows" state={stateOf(1)}
          detail={ready.length === 0 ? "Open a photo and pick the wall letters you can see in it." : undefined}>
          {coverage}
        </Step>
        <Step n={3} title="Draw the walls" state={stateOf(2)}
          detail={status === "estimated"
            ? undefined
            : "Done: the room has been scaled from a measured wall."}>
          {status === "estimated" && (
            <RoomSuggestion projectId={projectId} photos={photos ?? []} onOpen={onSuggestedRoom}
              onTrace={onEditWalls} emphasis={stateOf(2) === "next"} />
          )}
        </Step>
        <Step n={4} title={status === "calibrated" ? "Measure the rest and confirm" : "Measure one wall to set the scale"}
          state={stateOf(3)} last
          detail={status === "calibrated"
            ? "One wall is measured and the others follow your drawing. Check the rest with a tape, then confirm in Room size."
            : "Measure any one wall with a tape. Everything scales from it: walls, doors, windows and furniture positions."}>
          <button type="button" className="btn" onClick={goToRoomSize}>
            <RulerIcon /> Go to Room size
          </button>
        </Step>
      </ol>
      {viewer}
    </section>
  );
}

type StepState = "done" | "next" | "later";

const STEP_SPOKEN: Record<StepState, string> = { done: "done", next: "next step", later: "to do" };

/** One step of the photos-to-room way: a numbered marker, a title, its state in words. */
function Step({ n, title, state, detail, last, children }: {
  n: number;
  title: string;
  state: StepState;
  detail?: string;
  last?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li data-state={state} aria-current={state === "next" ? "step" : undefined}
      className={`relative grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 ${last ? "" : "pb-5"}`}>
      {!last && <span aria-hidden className="absolute start-[0.6875rem] top-7 bottom-1.5 w-px bg-line" />}
      <span aria-hidden
        className={`relative mt-0.5 flex size-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
          state === "done" ? "bg-accent text-sheet"
          : state === "next" ? "bg-ink text-sheet"
          : "border border-line bg-sheet text-muted"
        }`}>
        {state === "done" ? <CheckIcon size={12} /> : n}
      </span>
      <div className="min-w-0 space-y-2">
        <h3 className={`text-sm leading-7 font-semibold ${state === "later" ? "text-muted" : "text-ink"}`}>
          {title}
          <span className="sr-only">, {STEP_SPOKEN[state]}</span>
        </h3>
        {detail && <p className="-mt-1 text-xs text-muted">{detail}</p>}
        {children}
      </div>
    </li>
  );
}

/** Brings the room's size, where it is scaled and confirmed, into view. */
function goToRoomSize() {
  const target = document.getElementById("room-status");
  if (!target) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  target.querySelector<HTMLElement>("input, select")?.focus({ preventScroll: true });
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
    const letters = photo.walls.map(wallLetter).sort();
    return (
      <button type="button" onClick={onOpen}
        className="group relative block aspect-square w-full cursor-zoom-in overflow-hidden rounded-sm bg-wash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image */}
        <img src={photoUrl(projectId, photo.id, "thumbnail")} alt="Room photo, open larger"
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]" />
        {letters.length > 0 && (
          <>
            <span aria-hidden className="absolute start-1 bottom-1 rounded-full bg-ink/75 px-1.5 text-[10px] leading-4 font-semibold tracking-wide text-sheet">
              {letters.join(" ")}
            </span>
            <span className="sr-only">, shows wall{letters.length === 1 ? "" : "s"} {letters.join(", ")}</span>
          </>
        )}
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
      <div className="skeleton flex aspect-square items-center justify-center rounded-sm p-1 text-center text-[11px] text-muted">
        Preparing…
      </div>
    );
  }
  return (
    <div className="flex aspect-square flex-col justify-between rounded-sm bg-conflict-wash p-1.5 text-[11px] text-conflict">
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
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(64rem,calc(100vw-2rem))] overflow-hidden rounded-lg bg-sheet p-0 text-ink shadow-float backdrop:bg-night/70 open:animate-rise">
      {photo && (
        <div className="flex flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image */}
          <img src={photoUrl(projectId, photo.id, "full")} alt="Room photo"
            width={photo.width ?? undefined} height={photo.height ?? undefined}
            className="h-auto max-h-[calc(100dvh-9rem)] w-full bg-night object-contain" />
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 pt-3 text-xs"
            role="group" aria-label="Walls in this photo">
            <span className="text-muted">Walls you can see in it, lettered as on the plan:</span>
            {Array.from({ length: wallCount }, (_, index) => {
              const on = photo.walls.includes(index);
              return (
                <button key={index} type="button" aria-pressed={on}
                  aria-label={`Wall ${wallLetter(index)}`}
                  className={`h-8 min-w-8 cursor-pointer rounded-full border px-2 font-semibold transition-colors duration-150 ${on ? "border-ink bg-ink text-sheet" : "border-line bg-sheet text-ink hover:bg-wash"}`}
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
