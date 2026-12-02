/**
 * The furniture library on the client: choosing a colour from a photo and the
 * room item a saved piece becomes. Pure, so it is unit-tested.
 */
import type { components } from "./api-types";
import type { Catalog } from "./catalog";

export type LibraryItem = components["schemas"]["LibraryItemOut"];
export type LibraryFields = components["schemas"]["LibraryItemFields"];
type PhotoColour = components["schemas"]["PhotoColour"];
type ModelLook = components["schemas"]["ModelLook-Output"];

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

/** Lightness and saturation in HSL terms, 0 to 1. */
function lightnessAndSaturation(hex: string): [number, number] {
  const [r, g, b] = channels(hex) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
  return [lightness, saturation];
}

/**
 * The photo colour most likely to be the piece itself. Product photos are often
 * on a white or grey backdrop, so near-white, near-black and flat grey colours
 * are passed over when anything else makes up a fair share of the picture.
 */
export function suggestColour(colours: readonly PhotoColour[]): string | null {
  if (colours.length === 0) return null;
  const likely = colours.filter(({ hex, share }) => {
    const [lightness, saturation] = lightnessAndSaturation(hex);
    const backdrop = lightness > 0.9 || lightness < 0.08 || (saturation < 0.06 && lightness > 0.75);
    return !backdrop && share >= 0.08;
  });
  return (likely[0] ?? colours[0]!).hex;
}

/** The fields of a new room item a saved piece sets. Its own sizes, its own confirmation. */
export function itemFromLibrary(piece: LibraryItem, catalog: Catalog | null) {
  const family = catalog?.families.find((f) => f.id === piece.family_id);
  return {
    name: piece.name,
    kind: piece.kind,
    width_mm: piece.width_mm,
    depth_mm: piece.depth_mm,
    height_mm: piece.height_mm,
    dimension_source: piece.dimension_source,
    access: family ? family.access.map((a) => ({ ...a, faces: [...a.faces] })) : [],
    appearance: {
      family_id: piece.family_id,
      finish_id: piece.finish_id,
      color: piece.color,
      accent_color: piece.accent_color,
      model: modelLook(piece),
    },
  };
}

/**
 * The 3D model a piece brings into a room: only once it is ready and the user
 * approved it (turned it to face front and confirmed the sizes).
 */
export function modelLook(piece: LibraryItem): ModelLook | null {
  const model = piece.model;
  if (!model || model.status !== "ready" || !model.approved_at) return null;
  return model.source === "built"
    ? { asset_id: model.id, kind: "built", front_deg: model.front_deg, params: model.params }
    : { asset_id: model.id, kind: "glb", front_deg: model.front_deg, params: null };
}

/** The editable fields of a saved piece, for a full update. */
export function fieldsOf(piece: LibraryItem): LibraryFields {
  return {
    name: piece.name,
    family_id: piece.family_id,
    finish_id: piece.finish_id,
    color: piece.color,
    accent_color: piece.accent_color,
    width_mm: piece.width_mm,
    depth_mm: piece.depth_mm,
    height_mm: piece.height_mm,
    dimension_source: piece.dimension_source,
  };
}
