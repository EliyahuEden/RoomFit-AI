"use client";

import { useMemo, useState } from "react";

import { ArrowLeftIcon, PlusIcon, SearchIcon, StarIcon } from "@/components/icons";
import {
  CATEGORY_LABELS,
  filterFamilies,
  fittingVariants,
  itemFromCatalog,
  NO_FILTER,
  STYLE_LABELS,
  type CatalogFilter,
  type Category,
  type Family,
  type Finish,
  type Style,
} from "@/lib/catalog";
import type { DisplayUnit } from "@/lib/scene/types";
import { formatLength, withUnit } from "@/lib/scene/units";

import type { NewItem } from "../studio/Library";
import { FurnitureThumbnail } from "./FurnitureThumbnail";
import { endFurnitureDrag, startFurnitureDrag } from "./furnitureDrag";
import { useCatalog, useFavourites, useRecent } from "./useCatalog";

type Props = { unit: DisplayUnit; full: boolean; onAdd: (item: NewItem) => void };

/** Limits on an item's longer side, in mm. */
const SIZE_LIMITS = [null, 1000, 1500, 2000] as const;

export function CatalogBrowser({ unit, full, onAdd }: Props) {
  const { catalog, failure } = useCatalog();
  const favourites = useFavourites();
  const { recent, remember } = useRecent();
  const [filter, setFilter] = useState<CatalogFilter>(NO_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);

  const finishes = useMemo(
    () => new Map((catalog?.finishes ?? []).map((f) => [f.id, f])),
    [catalog],
  );
  const results = useMemo(
    () => (catalog ? filterFamilies(catalog, filter, favourites.favourites, recent) : []),
    [catalog, filter, favourites.favourites, recent],
  );

  if (failure) return <p className="text-xs text-conflict">The catalog didn’t load. {failure}</p>;
  if (!catalog) return <p className="text-xs text-muted">Loading the catalog…</p>;

  const open = openId ? catalog.families.find((f) => f.id === openId) : undefined;
  if (open) {
    return (
      <FamilyDetail
        key={open.id}
        family={open}
        finishes={finishes}
        unit={unit}
        full={full}
        maxLengthMm={filter.maxLengthMm}
        favourite={favourites.favourites.includes(open.id)}
        favouriteFailure={favourites.failure}
        onFavourite={() => void favourites.toggle(open.id)}
        onBack={() => setOpenId(null)}
        onAdd={(item) => {
          onAdd(item);
          remember(open.id);
        }}
      />
    );
  }

  const set = (patch: Partial<CatalogFilter>) => setFilter((current) => ({ ...current, ...patch }));
  const filtered = JSON.stringify(filter) !== JSON.stringify(NO_FILTER);
  const tabs: { value: CatalogFilter["category"]; label: string }[] = [
    { value: "all", label: "All" },
    { value: "favourites", label: "Favourites" },
    { value: "recent", label: "Recent" },
    ...(Object.keys(CATEGORY_LABELS) as Category[]).map((value) => ({
      value,
      label: CATEGORY_LABELS[value],
    })),
  ];

  return (
    <section aria-labelledby="catalog-title" className="space-y-3">
      <h2 id="catalog-title" className="sr-only">
        Catalog
      </h2>
      <label className="relative block">
        <span className="sr-only">Search furniture</span>
        <span className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted">
          <SearchIcon size={15} />
        </span>
        <input
          type="search"
          className="field ps-8"
          placeholder="Search, e.g. oak desk"
          value={filter.query}
          onChange={(event) => set({ query: event.target.value })}
        />
      </label>

      {/* One row that scrolls sideways: the list below starts higher. */}
      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]" role="group" aria-label="Show">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={filter.category === tab.value}
            onClick={() => set({ category: tab.value })}
            className="min-h-7 shrink-0 cursor-pointer rounded-full border border-line px-2.5 text-xs font-medium whitespace-nowrap text-muted transition-colors duration-150 hover:border-muted hover:text-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-sheet"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="block">
          <span className="label">Style</span>
          <select
            className="field"
            value={filter.style}
            onChange={(event) => set({ style: event.target.value as Style | "all" })}
          >
            <option value="all">Any style</option>
            {(Object.keys(STYLE_LABELS) as Style[]).map((style) => (
              <option key={style} value={style}>
                {STYLE_LABELS[style]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Longest side</span>
          <select
            className="field"
            value={String(filter.maxLengthMm)}
            onChange={(event) =>
              set({ maxLengthMm: event.target.value === "null" ? null : Number(event.target.value) })
            }
          >
            {SIZE_LIMITS.map((mm) => (
              <option key={String(mm)} value={String(mm)}>
                {mm === null ? "Any size" : `Up to ${withUnit(mm, unit)}`}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="text-xs text-muted" aria-live="polite">
        {results.length === 1 ? "1 piece" : `${results.length} pieces`}
        {filter.category === "recent" && " added recently in this browser"}
        <span className="hidden lg:inline"> · drag one onto the plan to place it</span>
      </p>

      {results.length === 0 ? (
        <div className="rounded-sm bg-wash p-3 text-xs text-muted">
          <p>
            {filter.category === "favourites" && favourites.favourites.length === 0
              ? "No favourites yet. Open a piece and mark it with the star to find it here."
              : filter.category === "recent" && recent.length === 0
                ? "Nothing added yet. Pieces you add from the catalog show up here."
                : "Nothing matches these filters."}
          </p>
          {filtered && (
            <button type="button" className="btn mt-2" onClick={() => setFilter(NO_FILTER)}>
              Show everything
            </button>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-1.5" aria-label="Furniture">
          {results.map((family) => (
            <li key={family.id}>
              <FamilyCard
                family={family}
                finish={finishes.get(family.finishes[0]!)}
                maxLengthMm={filter.maxLengthMm}
                favourite={favourites.favourites.includes(family.id)}
                full={full}
                onOpen={() => setOpenId(family.id)}
                onAdd={(item) => {
                  onAdd(item);
                  remember(family.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FamilyCard({
  family,
  finish,
  maxLengthMm,
  favourite,
  full,
  onOpen,
  onAdd,
}: {
  family: Family;
  finish: Finish | undefined;
  maxLengthMm: number | null;
  favourite: boolean;
  full: boolean;
  onOpen: () => void;
  onAdd: (item: NewItem) => void;
}) {
  const variant = fittingVariants(family, maxLengthMm)[0] ?? family.variants[0]!;
  const sizes = family.variants.length;
  // Dragged or quick-added, a piece comes in its first fitting size and first finish.
  const quick = () => itemFromCatalog(family, variant, family.finishes[0]!);
  return (
    <div className="group relative h-full">
      <button
        type="button"
        onClick={onOpen}
        draggable={!full}
        onDragStart={(event) => startFurnitureDrag(event, quick())}
        onDragEnd={endFurnitureDrag}
        data-testid="catalog-family"
        data-family={family.id}
        className="flex h-full w-full cursor-pointer flex-col rounded-md border border-line bg-sheet p-1.5 text-start transition-[border-color,box-shadow,translate] duration-150 hover:-translate-y-px hover:border-muted hover:shadow-raise active:cursor-grabbing"
      >
        <span className="relative block aspect-[4/3] rounded-sm bg-wash/70">
          <FurnitureThumbnail
            kind={family.kind}
            shape={family.shape}
            widthMm={variant.width_mm}
            depthMm={variant.depth_mm}
            heightMm={variant.height_mm}
            finish={finish}
            className="absolute inset-1.5 h-[calc(100%-0.75rem)] w-[calc(100%-0.75rem)]"
          />
          {favourite && (
            <span className="absolute start-1.5 top-1.5 text-wood-ink">
              <StarIcon size={13} fill="currentColor" label="Favourite" />
            </span>
          )}
        </span>
        <span className="mt-1.5 px-0.5 text-xs leading-tight font-semibold">{family.name}</span>
        <span className="px-0.5 text-[0.6875rem] text-muted">
          {sizes === 1 ? "1 size" : `${sizes} sizes`} · {family.finishes.length} finishes
        </span>
      </button>
      <button
        type="button"
        disabled={full}
        onClick={() => onAdd(quick())}
        aria-label={`Quick add: ${family.name}`}
        data-tip="Add in this size and the first finish"
        data-tip-side="top"
        className="absolute end-2.5 top-2.5 grid size-8 cursor-pointer place-items-center rounded-full bg-ink text-sheet shadow-raise transition-[opacity,scale] duration-150 hover:scale-105 focus-visible:opacity-100 disabled:hidden group-hover:opacity-100 [@media(hover:hover)]:opacity-0"
      >
        <PlusIcon size={16} />
      </button>
    </div>
  );
}

function FamilyDetail({
  family,
  finishes,
  unit,
  full,
  maxLengthMm,
  favourite,
  favouriteFailure,
  onFavourite,
  onBack,
  onAdd,
}: {
  family: Family;
  finishes: Map<string, Finish>;
  unit: DisplayUnit;
  full: boolean;
  maxLengthMm: number | null;
  favourite: boolean;
  favouriteFailure: string | null;
  onFavourite: () => void;
  onBack: () => void;
  onAdd: (item: NewItem) => void;
}) {
  const first = fittingVariants(family, maxLengthMm)[0] ?? family.variants[0]!;
  const [variantId, setVariantId] = useState(first.id);
  const [finishId, setFinishId] = useState(family.finishes[0]!);
  const [added, setAdded] = useState(0);
  const variant = family.variants.find((v) => v.id === variantId) ?? first;
  const finish = finishes.get(finishId);
  const size = (mm: number) => formatLength(mm, unit);

  return (
    <section aria-labelledby="family-title" className="space-y-3">
      <button type="button" className="btn btn-quiet -ms-2 !px-2" onClick={onBack}>
        <ArrowLeftIcon size={14} /> All furniture
      </button>
      <div className="relative aspect-[4/3] rounded-sm bg-wash/70">
        <FurnitureThumbnail
          kind={family.kind}
          shape={family.shape}
          widthMm={variant.width_mm}
          depthMm={variant.depth_mm}
          heightMm={variant.height_mm}
          finish={finish}
          className="absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)]"
        />
      </div>
      <div className="flex items-start justify-between gap-2">
        <h3 id="family-title" className="text-base leading-snug font-semibold">
          {family.name}
        </h3>
        <button
          type="button"
          className="btn btn-icon btn-quiet shrink-0 text-wood-ink"
          aria-pressed={favourite}
          aria-label={favourite ? "Remove from favourites" : "Add to favourites"}
          onClick={onFavourite}
        >
          <StarIcon size={18} fill={favourite ? "currentColor" : "none"} />
        </button>
      </div>
      {favouriteFailure && <p className="text-xs text-conflict">{favouriteFailure}</p>}

      <fieldset>
        <legend className="label">Size (width × depth × height, {unit})</legend>
        <div className="space-y-1">
          {family.variants.map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-center gap-2 rounded-xs border border-line px-2.5 py-1.5 text-sm has-checked:border-ink has-checked:bg-wash"
            >
              <input
                type="radio"
                name={`variant-${family.id}`}
                checked={option.id === variant.id}
                onChange={() => setVariantId(option.id)}
              />
              <span className="grow">{option.name}</span>
              <span className="text-xs whitespace-nowrap text-muted">
                {size(option.width_mm)} × {size(option.depth_mm)} × {size(option.height_mm)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">
          Finish: <span className="text-ink">{finish?.name ?? finishId}</span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {family.finishes.map((id) => {
            const option = finishes.get(id);
            return (
              <label key={id} className="cursor-pointer" title={option?.name ?? id}>
                <input
                  type="radio"
                  className="peer sr-only"
                  name={`finish-${family.id}`}
                  checked={id === finishId}
                  onChange={() => setFinishId(id)}
                  aria-label={option?.name ?? id}
                />
                <span
                  className="block size-7 rounded-full border border-line ring-offset-2 ring-offset-sheet peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent"
                  style={{ background: option?.color ?? "#d8cfc2" }}
                />
              </label>
            );
          })}
        </div>
      </fieldset>

      <p className="text-xs text-muted">
        Typical sizes, not a specific product. Added pieces are marked unconfirmed until you
        measure your own.
        {family.access.length > 0 && " Comes with suggested space to use it, which you can change."}
      </p>
      <button
        type="button"
        className="btn btn-primary w-full"
        disabled={full}
        onClick={() => {
          onAdd(itemFromCatalog(family, variant, finishId));
          setAdded((count) => count + 1);
        }}
      >
        Add {family.name.toLocaleLowerCase()} to room
      </button>
      <p className="text-xs text-muted" aria-live="polite">
        {added > 0 && (added === 1 ? "Added. It’s selected on the plan." : `Added ${added} times.`)}
      </p>
    </section>
  );
}
