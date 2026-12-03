"use client";

import { useEffect, useId, useRef, useState } from "react";

import { api, messageOf, photoUrl, surfaceUrl, type Photo, type Surface } from "@/lib/api";
import type { DisplayUnit } from "@/lib/scene/types";
import { parseLengthInRange, formatLength } from "@/lib/scene/units";

type Corner = [number, number];
/** Top-left, top-right, bottom-right, bottom-left, as fractions of the photo. */
const START: Corner[] = [
  [0.3, 0.55],
  [0.7, 0.55],
  [0.85, 0.9],
  [0.15, 0.9],
];
const CORNER_NAMES = ["top-left", "top-right", "bottom-right", "bottom-left"];
const TILE_RANGE = { min: 50, max: 10_000 };
const NUDGE = 0.005;

export type PhotoToolMode = { kind: "colour" } | { kind: "surface" };

type Props = {
  projectId: string;
  photos: Photo[];
  mode: PhotoToolMode | null;
  /** What the colour or texture is for, in words: "walls" or "floor". */
  target: string;
  unit: DisplayUnit;
  onColour: (hex: string) => void;
  onSurface: (surface: Surface) => void;
  onClose: () => void;
};

/**
 * Take a look from a room photo: click a spot to pick its colour, or mark the
 * four corners of a patch of floor or wall and give its real size to make a
 * repeating texture (straightened on the server, see docs/10).
 */
export function PhotoTools({ projectId, photos, mode, target, unit, onColour, onSurface, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const ready = photos.filter((photo) => photo.status === "ready");
  const [photoId, setPhotoId] = useState<string | null>(null);
  const photo = ready.find((p) => p.id === photoId) ?? ready[0] ?? null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (mode && !dialog.open) dialog.showModal();
    if (!mode && dialog.open) dialog.close();
  }, [mode]);

  const title = mode?.kind === "surface" ? `Make a ${target} texture from a photo` : `Pick the ${target} colour from a photo`;
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(60rem,calc(100vw-2rem))] overflow-y-auto rounded-sm border border-line bg-sheet p-0 text-ink shadow-float backdrop:bg-ink/50">
      {mode && (
        <div className="space-y-3 p-4">
          <h2 className="font-display text-lg">{title}</h2>
          {ready.length === 0 ? (
            <p className="text-sm text-muted">Add a photo of the room first, in the Photos section.</p>
          ) : (
            <>
              {ready.length > 1 && (
                <div role="radiogroup" aria-label="Photo" className="flex gap-1.5 overflow-x-auto pb-1">
                  {ready.map((p, index) => (
                    <button key={p.id} type="button" role="radio" aria-checked={p.id === photo?.id}
                      aria-label={`Photo ${index + 1}`}
                      onClick={() => setPhotoId(p.id)}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-xs border-2 ${p.id === photo?.id ? "border-accent" : "border-transparent"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image */}
                      <img src={photoUrl(projectId, p.id, "thumbnail")} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {photo && mode.kind === "colour" && (
                <ColourPicker key={photo.id} projectId={projectId} photo={photo}
                  onPick={(hex) => {
                    onColour(hex);
                    onClose();
                  }} />
              )}
              {photo && mode.kind === "surface" && (
                <PatchMarker key={photo.id} projectId={projectId} photo={photo} unit={unit} target={target}
                  onMade={(surface) => {
                    onSurface(surface);
                    onClose();
                  }} />
              )}
            </>
          )}
          <div className="flex justify-end">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** The average colour of a small square around a point of an image. */
export function averageColour(data: Uint8ClampedArray): string {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    r += data[i]!;
    g += data[i + 1]!;
    b += data[i + 2]!;
    n += 1;
  }
  const hex = (v: number) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function ColourPicker({ projectId, photo, onPick }: { projectId: string; photo: Photo; onPick: (hex: string) => void }) {
  const image = useRef<HTMLImageElement>(null);
  const [hover, setHover] = useState<string | null>(null);

  const sample = (event: React.MouseEvent<HTMLImageElement>): string | null => {
    const img = image.current;
    if (!img || !img.naturalWidth) return null;
    const box = img.getBoundingClientRect();
    const x = Math.round(((event.clientX - box.left) / box.width) * img.naturalWidth);
    const y = Math.round(((event.clientY - box.top) / box.height) * img.naturalHeight);
    const canvas = document.createElement("canvas");
    const size = 9;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(img, x - 4, y - 4, size, size, 0, 0, size, size);
    return averageColour(context.getImageData(0, 0, size, size).data);
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">
        Click a spot that shows the colour in even light, away from shadows and reflections.
      </p>
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image */}
        <img ref={image} src={photoUrl(projectId, photo.id, "full")} alt="Room photo: click to pick a colour"
          className="max-h-[60dvh] w-full cursor-crosshair rounded-xs bg-ink/5 object-contain"
          onMouseMove={(event) => setHover(sample(event))}
          onClick={(event) => {
            const hex = sample(event);
            if (hex) onPick(hex);
          }} />
      </div>
      {photo.colours.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          Main colours of this photo:
          {photo.colours.map((colour) => (
            <button key={colour.hex} type="button" className="h-6 w-6 rounded-full border border-line"
              style={{ background: colour.hex }} aria-label={`Use ${colour.hex}`}
              onClick={() => onPick(colour.hex)} />
          ))}
        </div>
      )}
      <p className="flex items-center gap-2 text-xs text-muted" aria-live="polite">
        <span className="inline-block h-4 w-4 rounded-full border border-line" style={{ background: hover ?? "transparent" }} />
        {hover ?? "Move over the photo to preview"}
      </p>
    </div>
  );
}

function PatchMarker({ projectId, photo, unit, target, onMade }: {
  projectId: string;
  photo: Photo;
  unit: DisplayUnit;
  target: string;
  onMade: (surface: Surface) => void;
}) {
  const [corners, setCorners] = useState<Corner[]>(START);
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const widthId = useId();
  const heightId = useId();
  const aspect = photo.width && photo.height ? photo.width / photo.height : 4 / 3;

  const move = (index: number, to: Corner) =>
    setCorners((now) => now.map((c, i) => (i === index ? [Math.min(1, Math.max(0, to[0])), Math.min(1, Math.max(0, to[1]))] : c)));

  const fromPointer = (event: React.PointerEvent): Corner | null => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return null;
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  };

  const make = async () => {
    const w = parseLengthInRange(width, unit, TILE_RANGE);
    const h = parseLengthInRange(height, unit, TILE_RANGE);
    if (!w.ok || !h.ok) {
      setProblem(`Enter the patch’s real width and height. ${!w.ok ? w.reason : !h.ok ? h.reason : ""}`);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      onMade(await api.createSurface(projectId, {
        photo_id: photo.id,
        corners: corners.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))] as [number, number]),
        tile_width_mm: w.mm,
        tile_height_mm: h.mm,
      }));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const points = corners.map(([x, y]) => `${x * 1000},${(y * 1000) / aspect}`).join(" ");
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
      <div className="space-y-2">
        <p className="text-xs text-muted">
          Drag the four corners onto a patch of {target} you know the size of: a few tiles, boards or
          a rug-free stretch. Select a corner and use the arrow keys to place it exactly.
        </p>
        <div className="relative select-none" style={{ aspectRatio: String(aspect) }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image */}
          <img src={photoUrl(projectId, photo.id, "full")} alt="Room photo with a patch marked on it"
            className="absolute inset-0 h-full w-full rounded-xs object-fill" />
          <svg ref={svg} viewBox={`0 0 1000 ${1000 / aspect}`} className="absolute inset-0 h-full w-full touch-none"
            onPointerMove={(event) => {
              if (dragging === null) return;
              const to = fromPointer(event);
              if (to) move(dragging, to);
            }}
            onPointerUp={() => setDragging(null)}
            onPointerCancel={() => setDragging(null)}>
            <polygon points={points} fill="rgb(255 255 255 / 0.18)" stroke="white" strokeWidth={3}
              vectorEffect="non-scaling-stroke" />
            <polygon points={points} fill="none" stroke="#292e2c" strokeWidth={1} strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke" />
            {corners.map(([x, y], index) => (
              <circle key={index} cx={x * 1000} cy={(y * 1000) / aspect} r={14} tabIndex={0} role="slider"
                aria-label={`Patch corner, ${CORNER_NAMES[index]}`}
                aria-valuetext={`${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`}
                aria-valuenow={Math.round(x * 100)} aria-valuemin={0} aria-valuemax={100}
                className="cursor-grab fill-accent stroke-white focus-visible:outline-none focus-visible:[stroke-width:6]"
                strokeWidth={3}
                onPointerDown={(event) => {
                  (event.target as Element).setPointerCapture?.(event.pointerId);
                  setDragging(index);
                }}
                onKeyDown={(event) => {
                  const step = event.shiftKey ? NUDGE * 5 : NUDGE;
                  const delta: Record<string, Corner> = {
                    ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
                  };
                  const d = delta[event.key];
                  if (!d) return;
                  event.preventDefault();
                  move(index, [x + d[0], y + d[1]]);
                }} />
            ))}
          </svg>
        </div>
      </div>
      <div className="space-y-3">
        <p className="text-xs text-muted">
          The real size of the marked patch, from top-left to top-right (width) and top-left to
          bottom-left (height). The texture repeats at this size.
        </p>
        <div>
          <label htmlFor={widthId} className="label">Width ({unit})</label>
          <input id={widthId} className="field" inputMode="decimal" value={width}
            placeholder={formatLength(600, unit)} onChange={(event) => setWidth(event.target.value)} />
        </div>
        <div>
          <label htmlFor={heightId} className="label">Height ({unit})</label>
          <input id={heightId} className="field" inputMode="decimal" value={height}
            placeholder={formatLength(600, unit)} onChange={(event) => setHeight(event.target.value)} />
        </div>
        <button type="button" className="btn btn-primary w-full justify-center" disabled={busy}
          onClick={() => void make()}>
          {busy ? "Straightening…" : "Make the texture"}
        </button>
        {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
        <p className="text-xs text-muted">
          Only the look changes. Fit is always checked on the room’s measurements.
        </p>
      </div>
    </div>
  );
}

/** A small preview of a made texture. */
export function SurfaceSwatch({ projectId, surfaceId, label }: { projectId: string; surfaceId: string; label: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private, access-checked API image
    <img src={surfaceUrl(projectId, surfaceId)} alt={label} className="h-8 w-8 rounded-xs border border-line object-cover" />
  );
}
