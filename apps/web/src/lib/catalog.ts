/**
 * The furniture catalog on the client: types, search and filters, and the
 * item a catalog choice turns into. Pure, so it is unit-tested.
 */
import type { components } from "./api-types";
import type { Item } from "./scene/types";

type Schemas = components["schemas"];

export type Catalog = Schemas["Catalog"];
export type Family = Schemas["Family"];
export type Finish = Schemas["Finish"];
export type Variant = Schemas["Variant"];
export type Category = Schemas["Category"];
export type Style = Schemas["Style"];
export type Appearance = NonNullable<Item["appearance"]>;

export const CATEGORY_LABELS: Record<Category, string> = {
  bedroom: "Bedroom",
  living: "Living",
  dining: "Dining",
  office: "Office",
  storage: "Storage",
  decor: "Rugs and lamps",
};

export const STYLE_LABELS: Record<Style, string> = {
  minimal: "Minimal",
  warm: "Warm",
  classic: "Classic",
};

export type CatalogFilter = {
  query: string;
  category: Category | "all" | "favourites" | "recent";
  style: Style | "all";
  /** Only variants whose longer side is at most this, in mm. */
  maxLengthMm: number | null;
};

export const NO_FILTER: CatalogFilter = {
  query: "",
  category: "all",
  style: "all",
  maxLengthMm: null,
};

const normalise = (text: string) =>
  text.toLocaleLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** Every word of the query must appear in the family's name, kind, category or finishes. */
function matchesQuery(family: Family, finishes: Map<string, Finish>, query: string): boolean {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalise(
    [
      family.name,
      family.kind,
      CATEGORY_LABELS[family.category],
      ...family.styles,
      ...family.variants.map((v) => v.name),
      ...family.finishes.map((id) => finishes.get(id)?.name ?? ""),
    ].join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

export function fittingVariants(family: Family, maxLengthMm: number | null): Variant[] {
  if (maxLengthMm === null) return family.variants;
  return family.variants.filter((v) => Math.max(v.width_mm, v.depth_mm) <= maxLengthMm);
}

/**
 * Families that pass every filter, in catalog order. Favourites and recent keep
 * the order of their own lists (most recent first), which is what people expect.
 */
export function filterFamilies(
  catalog: Catalog,
  filter: CatalogFilter,
  favourites: readonly string[],
  recent: readonly string[],
): Family[] {
  const finishes = new Map(catalog.finishes.map((f) => [f.id, f]));
  let families = catalog.families;
  if (filter.category === "favourites" || filter.category === "recent") {
    const ids = filter.category === "favourites" ? favourites : recent;
    const byId = new Map(families.map((f) => [f.id, f]));
    families = ids.flatMap((id) => byId.get(id) ?? []);
  } else if (filter.category !== "all") {
    families = families.filter((f) => f.category === filter.category);
  }
  return families.filter(
    (family) =>
      (filter.style === "all" || family.styles.includes(filter.style)) &&
      fittingVariants(family, filter.maxLengthMm).length > 0 &&
      matchesQuery(family, finishes, filter.query),
  );
}

export const RECENT_LIMIT = 8;

/** Most recent first, without repeats, at most RECENT_LIMIT. */
export function pushRecent(recent: readonly string[], familyId: string): string[] {
  return [familyId, ...recent.filter((id) => id !== familyId)].slice(0, RECENT_LIMIT);
}

/** The fields of a new item a catalog choice sets. Sizes are typical, so unconfirmed. */
export function itemFromCatalog(family: Family, variant: Variant, finishId: string) {
  return {
    name: family.name,
    kind: family.kind,
    width_mm: variant.width_mm,
    depth_mm: variant.depth_mm,
    height_mm: variant.height_mm,
    dimension_source: "unconfirmed" as const,
    access: family.access.map((a) => ({ ...a, faces: [...a.faces] })),
    appearance: { family_id: family.id, finish_id: finishId, color: null, accent_color: null, model: null },
  };
}

/** The item's finish, in its photo colour when it has one. */
export function finishOf(
  catalog: Catalog | null,
  appearance: { finish_id: string; color: string | null; [other: string]: unknown } | null | undefined,
): Finish | null {
  if (!catalog || !appearance) return null;
  const finish = catalog.finishes.find((f) => f.id === appearance.finish_id);
  if (!finish) return null;
  return appearance.color ? { ...finish, color: appearance.color } : finish;
}

export function familyOf(catalog: Catalog | null, appearance: Item["appearance"]): Family | null {
  if (!catalog || !appearance) return null;
  return catalog.families.find((f) => f.id === appearance.family_id) ?? null;
}
