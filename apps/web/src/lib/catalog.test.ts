import { describe, expect, it } from "vitest";

import {
  filterFamilies,
  fittingVariants,
  itemFromCatalog,
  NO_FILTER,
  pushRecent,
  RECENT_LIMIT,
  type Catalog,
  type Family,
} from "./catalog";

const family = (patch: Partial<Family>): Family => ({
  id: "x",
  name: "X",
  kind: "storage",
  shape: "drawer-unit",
  category: "storage",
  styles: ["minimal"],
  finishes: ["oak"],
  access: [],
  variants: [{ id: "a", name: "A", width_mm: 800, depth_mm: 400, height_mm: 800 }],
  ...patch,
});

const catalog: Catalog = {
  version: "2026-12-01",
  finishes: [
    { id: "oak", name: "Light oak", material: "wood", color: "#c9a57d" },
    { id: "olive", name: "Olive wool", material: "fabric", color: "#8d977c" },
  ],
  families: [
    family({
      id: "sofa",
      name: "Square-arm sofa",
      kind: "sofa",
      category: "living",
      styles: ["minimal"],
      finishes: ["olive"],
      access: [{ faces: ["front"], depth_mm: 400 }],
      variants: [
        { id: "two", name: "Two seats", width_mm: 1750, depth_mm: 900, height_mm: 800 },
        { id: "three", name: "Three seats", width_mm: 2250, depth_mm: 950, height_mm: 800 },
      ],
    }),
    family({ id: "chest", name: "Chest of drawers", styles: ["classic"] }),
    family({ id: "bed", name: "Panel bed", kind: "bed", category: "bedroom", styles: ["classic"],
      variants: [{ id: "d", name: "Double", width_mm: 1450, depth_mm: 2050, height_mm: 1000 }] }),
  ],
};

const ids = (families: Family[]) => families.map((f) => f.id);

describe("catalog filters", () => {
  it("shows everything with no filter", () => {
    expect(ids(filterFamilies(catalog, NO_FILTER, [], []))).toEqual(["sofa", "chest", "bed"]);
  });

  it("searches names, finishes and categories, every word, ignoring case and accents", () => {
    const search = (query: string) => ids(filterFamilies(catalog, { ...NO_FILTER, query }, [], []));
    expect(search("SOFA")).toEqual(["sofa"]);
    expect(search("olive")).toEqual(["sofa"]);
    expect(search("bédroom")).toEqual(["bed"]);
    expect(search("panel double")).toEqual(["bed"]);
    expect(search("panel sofa")).toEqual([]);
  });

  it("filters by category and style", () => {
    expect(ids(filterFamilies(catalog, { ...NO_FILTER, category: "living" }, [], []))).toEqual(["sofa"]);
    expect(ids(filterFamilies(catalog, { ...NO_FILTER, style: "classic" }, [], []))).toEqual(["chest", "bed"]);
  });

  it("keeps only families with a variant short enough", () => {
    const short = filterFamilies(catalog, { ...NO_FILTER, maxLengthMm: 2000 }, [], []);
    expect(ids(short)).toEqual(["sofa", "chest"]);
    expect(fittingVariants(short[0]!, 2000).map((v) => v.id)).toEqual(["two"]);
  });

  it("lists favourites and recent in their own order and skips unknown ids", () => {
    expect(ids(filterFamilies(catalog, { ...NO_FILTER, category: "favourites" }, ["bed", "gone", "sofa"], [])))
      .toEqual(["bed", "sofa"]);
    expect(ids(filterFamilies(catalog, { ...NO_FILTER, category: "recent" }, [], ["chest"]))).toEqual(["chest"]);
  });
});

describe("recent", () => {
  it("puts the newest first without repeats, up to the limit", () => {
    expect(pushRecent(["a", "b"], "b")).toEqual(["b", "a"]);
    const many = Array.from({ length: 20 }, (_, i) => String(i)).reduce<string[]>(pushRecent, []);
    expect(many).toHaveLength(RECENT_LIMIT);
    expect(many[0]).toBe("19");
  });
});

describe("items from the catalog", () => {
  it("are unconfirmed, carry the family's access and look, and copy access", () => {
    const sofa = catalog.families[0]!;
    const item = itemFromCatalog(sofa, sofa.variants[1]!, "olive");
    expect(item).toMatchObject({
      name: "Square-arm sofa", kind: "sofa", width_mm: 2250, depth_mm: 950, height_mm: 800,
      dimension_source: "unconfirmed", appearance: { family_id: "sofa", finish_id: "olive" },
    });
    item.access[0]!.faces.push("back");
    expect(sofa.access[0]!.faces).toEqual(["front"]);
  });
});
