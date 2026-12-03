"use client";

import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CameraIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { endFurnitureDrag, startFurnitureDrag } from "@/features/catalog/furnitureDrag";
import { FurnitureThumbnail } from "@/features/catalog/FurnitureThumbnail";
import { useCatalog } from "@/features/catalog/useCatalog";
import type { NewItem } from "@/features/studio/Library";
import { api, libraryPhotoUrl, messageOf, type PhotoType } from "@/lib/api";
import { CATEGORY_LABELS, finishOf, type Catalog, type Category } from "@/lib/catalog";
import { fieldsOf, itemFromLibrary, suggestColour, type LibraryItem } from "@/lib/library";
import { LIMITS, type DisplayUnit } from "@/lib/scene/types";

import { ModelSection } from "./ModelSection";
import { formatLength, parseLengthInRange } from "@/lib/scene/units";

const TYPES: PhotoType[] = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 15 * 1024 * 1024;
const POLL_MS = 1500;

type Props = { unit: DisplayUnit; full: boolean; onAdd: (item: NewItem) => void };

/**
 * The user's own furniture, saved once and added to any room. A photo gives
 * the piece its colour; the sizes are always typed in.
 */
export function LibraryPanel({ unit, full, onAdd }: Props) {
  const { catalog } = useCatalog();
  const [pieces, setPieces] = useState<LibraryItem[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [adding, setAdding] = useState(false);
  const reload = () => setRefresh((n) => n + 1);

  useEffect(() => {
    let active = true;
    api.library().then(
      (found) => {
        if (active) setPieces(found);
      },
      (error) => {
        if (active) setProblem(messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [refresh]);

  const pending = pieces?.some(
    (piece) => piece.photo?.status === "processing" || piece.model?.status === "processing",
  ) ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setRefresh((n) => n + 1), POLL_MS);
    return () => clearInterval(timer);
  }, [pending]);

  return (
    <section aria-labelledby="library-title" className="space-y-3">
      <h2 id="library-title" className="section-title">
        Saved pieces
      </h2>
      {!adding && (
        <button type="button" className="btn w-full" onClick={() => setAdding(true)}>
          <CameraIcon /> Save a piece from a photo
        </button>
      )}
      {adding && catalog && (
        <SavePieceForm catalog={catalog} unit={unit}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }} />
      )}
      {problem && (
        <p role="alert" className="text-xs text-conflict">
          {problem}
        </p>
      )}
      {pieces?.length === 0 && !adding && (
        <p className="text-xs text-muted">
          Save furniture you own with its real sizes and a photo, then add it to any room.
        </p>
      )}
      {pieces && pieces.length > 0 && (
        <ul className="space-y-2" data-testid="library-list">
          {pieces.map((piece) => (
            <li key={piece.id}>
              <PieceCard piece={piece} catalog={catalog} unit={unit} full={full}
                onAdd={() => onAdd(itemFromLibrary(piece, catalog))}
                toItem={() => itemFromLibrary(piece, catalog)}
                onChanged={reload} onProblem={setProblem} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PieceCard({
  piece,
  catalog,
  unit,
  full,
  onAdd,
  toItem,
  onChanged,
  onProblem,
}: {
  piece: LibraryItem;
  catalog: Catalog | null;
  unit: DisplayUnit;
  full: boolean;
  onAdd: () => void;
  /** The piece as a new room item, for dragging onto the plan. */
  toItem: () => NewItem;
  onChanged: () => void;
  onProblem: (message: string | null) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Which colour the swatches set: the piece's own, or its legs and frame.
  const [target, setTarget] = useState<"main" | "accent">("main");
  const family = catalog?.families.find((f) => f.id === piece.family_id);
  const finish = finishOf(catalog, piece) ?? undefined;
  const photo = piece.photo;
  const suggested = photo?.status === "ready" ? suggestColour(photo.colours) : null;
  const chosen = target === "main" ? piece.color : piece.accent_color;

  const setColour = async (hex: string | null) => {
    onProblem(null);
    const change = target === "main" ? { color: hex } : { accent_color: hex };
    try {
      await api.updateLibraryItem(piece.id, { ...fieldsOf(piece), ...change });
      onChanged();
    } catch (error) {
      onProblem(messageOf(error));
    }
  };

  if (editing && catalog) {
    return (
      <SavePieceForm catalog={catalog} unit={unit} piece={piece}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }} />
    );
  }

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteLibraryItem(piece.id);
      setConfirming(false);
      onChanged();
    } catch (error) {
      onProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-sm border border-line bg-paper p-2" aria-label={piece.name}
      data-testid="library-piece">
      {/* The header drags onto the plan, as catalog cards do. */}
      <div className={`flex gap-2 ${full ? "" : "cursor-grab active:cursor-grabbing"}`} draggable={!full}
        onDragStart={(event) => startFurnitureDrag(event, toItem())} onDragEnd={endFurnitureDrag}>
        <div className="size-12 shrink-0 rounded-xs bg-sheet p-1">
          {family && (
            <FurnitureThumbnail kind={piece.kind} shape={family.shape} widthMm={piece.width_mm}
              depthMm={piece.depth_mm} heightMm={piece.height_mm} finish={finish}
              accent={piece.accent_color} className="h-full w-full" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{piece.name}</p>
          <p className="text-xs whitespace-nowrap text-muted tabular-nums">
            {formatLength(piece.width_mm, unit)}×{formatLength(piece.depth_mm, unit)}×
            {formatLength(piece.height_mm, unit)} {unit}
          </p>
          {piece.dimension_source === "unconfirmed" && (
            <p className="text-xs text-caution">Sizes not measured yet</p>
          )}
        </div>
        {photo?.status === "ready" && (
          // eslint-disable-next-line @next/next/no-img-element -- private, owner-checked API image
          <img src={libraryPhotoUrl(piece.id, "thumbnail")} alt={`Photo of ${piece.name}`}
            className="size-12 shrink-0 rounded-xs object-cover" />
        )}
      </div>

      {photo?.status === "processing" && (
        <p className="mt-2 text-xs text-muted" role="status">Preparing the photo…</p>
      )}
      {photo?.status === "failed" && (
        <p className="mt-2 text-xs text-conflict">{photo.failure}</p>
      )}
      {photo?.status === "ready" && photo.colours.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <div className="inline-flex rounded-xs bg-wash p-0.5" role="group" aria-label="Colour to set">
            {(["main", "accent"] as const).map((value) => (
              <button key={value} type="button" className="segment min-h-6 text-[11px]"
                aria-pressed={target === value} onClick={() => setTarget(value)}>
                {value === "main" ? "Main colour" : "Legs and frame"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup"
            aria-label={`${target === "main" ? "Colour" : "Legs and frame colour"} of ${piece.name}`}>
            {photo.colours.map(({ hex }) => (
              <button key={hex} type="button" role="radio" aria-checked={chosen === hex}
                aria-label={target === "main" && hex === suggested ? `${hex}, suggested` : hex} title={hex}
                onClick={() => void setColour(hex)}
                className="size-5 cursor-pointer rounded-full border border-line ring-offset-2 ring-offset-paper aria-checked:ring-2 aria-checked:ring-ink"
                style={{ background: hex }} />
            ))}
            <button type="button" role="radio" aria-checked={chosen === null}
              onClick={() => void setColour(null)}
              className="ms-1 cursor-pointer rounded-full px-1.5 text-xs text-muted underline-offset-2 hover:text-ink aria-checked:font-semibold aria-checked:text-ink">
              {target === "main" ? "Finish colour" : "Same as main"}
            </button>
            {target === "main" && piece.color === null && suggested && (
              <button type="button" className="text-xs text-accent underline underline-offset-2"
                onClick={() => void setColour(suggested)}>
                Use suggested
              </button>
            )}
          </div>
        </div>
      )}

      <ModelSection piece={piece} unit={unit} onChanged={onChanged} />

      <div className="mt-2 grid grid-cols-[1fr_auto_auto] gap-1.5">
        <button type="button" className="btn btn-primary min-h-8 text-xs" disabled={full} onClick={onAdd}>
          <PlusIcon size={14} /> Add to room
        </button>
        <button type="button" className="btn min-h-8 px-2" onClick={() => setEditing(true)}>
          <PencilIcon size={14} label={`Edit ${piece.name}`} />
        </button>
        <button type="button" className="btn min-h-8 px-2" onClick={() => setConfirming(true)}>
          <TrashIcon size={14} label={`Delete ${piece.name}`} />
        </button>
      </div>
      <ConfirmDialog open={confirming} title={`Delete ${piece.name}?`} confirmLabel="Delete piece"
        busy={busy} onConfirm={() => void remove()} onCancel={() => setConfirming(false)}>
        It, its photo and its 3D model are removed from your library. Rooms you already added it to keep it.
      </ConfirmDialog>
    </article>
  );
}

const SIZE_LABELS = { width: "Width", depth: "Depth", height: "Height" } as const;

/** Saves a new piece, or changes `piece` when given. */
function SavePieceForm({
  catalog,
  unit,
  piece,
  onCancel,
  onSaved,
}: {
  catalog: Catalog;
  unit: DisplayUnit;
  piece?: LibraryItem;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const known = piece && catalog.families.some((f) => f.id === piece.family_id);
  const [familyId, setFamilyId] = useState(known ? piece!.family_id : catalog.families[0]!.id);
  const family = catalog.families.find((f) => f.id === familyId)!;
  const [finishId, setFinishId] = useState(
    piece && family.finishes.includes(piece.finish_id) ? piece.finish_id : family.finishes[0]!,
  );
  const [name, setName] = useState(piece?.name ?? "");
  const [sizes, setSizes] = useState(
    piece
      ? {
          width: formatLength(piece.width_mm, unit),
          depth: formatLength(piece.depth_mm, unit),
          height: formatLength(piece.height_mm, unit),
        }
      : { width: "", depth: "", height: "" },
  );
  const [measured, setMeasured] = useState(piece?.dimension_source === "user_confirmed");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const finishes = new Map(catalog.finishes.map((f) => [f.id, f]));
  const categories = Object.keys(CATEGORY_LABELS) as Category[];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const heightRange = family.kind === "rug" ? LIMITS.rugHeight : LIMITS.height;
    const width = parseLengthInRange(sizes.width, unit, LIMITS.footprint);
    const depth = parseLengthInRange(sizes.depth, unit, LIMITS.footprint);
    const height = parseLengthInRange(sizes.height, unit, heightRange);
    if (!width.ok) return setError(`Width: ${width.reason}`);
    if (!depth.ok) return setError(`Depth: ${depth.reason}`);
    if (!height.ok) return setError(`Height: ${height.reason}`);
    if (file && !TYPES.includes(file.type as PhotoType)) return setError("Use a JPEG, PNG or WebP photo.");
    if (file && file.size > MAX_BYTES) return setError("Photos must be under 15 MB.");
    setSaving(true);
    setError(null);
    try {
      const fields = {
        name: name.trim() || family.name,
        family_id: family.id,
        finish_id: finishId,
        // Colours chosen from the photo are kept; a new photo can change them later.
        color: piece?.color ?? null,
        accent_color: piece?.accent_color ?? null,
        width_mm: width.mm,
        depth_mm: depth.mm,
        height_mm: height.mm,
        dimension_source: measured ? ("user_confirmed" as const) : ("unconfirmed" as const),
      };
      const saved = piece
        ? await api.updateLibraryItem(piece.id, fields)
        : await api.createLibraryItem(fields);
      if (file) {
        try {
          await api.uploadLibraryPhoto(saved.id, file, file.type as PhotoType);
        } catch (failure) {
          // The piece is saved; say so rather than lose it.
          setError(`Saved without its photo: ${messageOf(failure)}`);
          setSaving(false);
          onSaved();
          return;
        }
      }
      onSaved();
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-label={piece ? `Edit ${piece.name}` : "Save a piece"}
      className="space-y-2 rounded-sm border border-accent bg-sheet p-3">
      <input ref={input} type="file" accept={TYPES.join(",")} hidden aria-label="Photo of the piece"
        onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      <button type="button" className="btn w-full" onClick={() => input.current?.click()}>
        <CameraIcon /> {file ? "Change photo" : piece?.photo ? "Replace photo" : "Choose a photo"}
      </button>
      {file && <p className="truncate text-xs text-muted">{file.name}</p>}
      <p className="text-xs text-muted">
        The photo gives the piece its colour. Location and camera details are removed.
      </p>

      <label className="block">
        <span className="label">Looks most like</span>
        <select className="field" value={familyId}
          onChange={(event) => {
            const next = catalog.families.find((f) => f.id === event.target.value)!;
            setFamilyId(next.id);
            setFinishId(next.finishes[0]!);
          }}>
          {categories.map((category) => (
            <optgroup key={category} label={CATEGORY_LABELS[category]}>
              {catalog.families.filter((f) => f.category === category).map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Material</span>
        <select className="field" value={finishId} onChange={(event) => setFinishId(event.target.value)}>
          {family.finishes.map((id) => (
            <option key={id} value={id}>{finishes.get(id)?.name ?? id}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Name</span>
        <input className="field" maxLength={LIMITS.nameLength} placeholder={family.name} value={name}
          onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="grid grid-cols-3 gap-1.5">
        {(["width", "depth", "height"] as const).map((key) => (
          <label key={key} className="block">
            <span className="label">{SIZE_LABELS[key]} ({unit})</span>
            <input className="field" inputMode="decimal" autoComplete="off" value={sizes[key]}
              onChange={(event) => setSizes({ ...sizes, [key]: event.target.value })} />
          </label>
        ))}
      </div>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5 accent-(--color-accent)" checked={measured}
          onChange={(event) => setMeasured(event.target.checked)} />
        I measured these sizes myself
      </label>
      {error && (
        <p role="alert" className="text-xs text-conflict">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving…" : piece ? "Save changes" : "Save piece"}
        </button>
      </div>
    </form>
  );
}
