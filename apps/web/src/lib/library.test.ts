import { describe, expect, it } from "vitest";

import { PLAN_INK, readableFill } from "@/features/studio/colors";

import type { Catalog } from "./catalog";
import { finishOf } from "./catalog";
import { itemFromLibrary, suggestColour, type LibraryItem } from "./library";
import { contrast } from "./three/materials";

describe("suggestColour", () => {
  it("passes over a white backdrop for the piece's own colour", () => {
    expect(suggestColour([
      { hex: "#f6f5f3", share: 0.62 },
      { hex: "#7b5a3c", share: 0.3 },
      { hex: "#2a2622", share: 0.08 },
    ])).toBe("#7b5a3c");
  });

  it("passes over flat grey and near-black backdrops too", () => {
    expect(suggestColour([
      { hex: "#c8c8c8", share: 0.5 },
      { hex: "#0b0b0b", share: 0.2 },
      { hex: "#8d977c", share: 0.2 },
    ])).toBe("#8d977c");
  });

  it("keeps a white piece when white is all there is", () => {
    expect(suggestColour([{ hex: "#f4f2ee", share: 0.97 }, { hex: "#d9d6cf", share: 0.03 }])).toBe("#f4f2ee");
  });

  it("ignores tiny specks of colour", () => {
    expect(suggestColour([{ hex: "#f7f7f7", share: 0.96 }, { hex: "#c03a2b", share: 0.04 }])).toBe("#f7f7f7");
  });

  it("has nothing to suggest without colours", () => {
    expect(suggestColour([])).toBeNull();
  });
});

describe("photo colours on the plan", () => {
  const samples = ["#000000", "#1b1b1b", "#3a2416", "#0f2a5c", "#7b5a3c", "#c03a2b", "#ffffff", "#808080"];
  it.each(samples)("ink labels stay readable on %s", (colour) => {
    expect(contrast(PLAN_INK, readableFill(colour))).toBeGreaterThanOrEqual(4.5);
  });

  it("a photo colour replaces the finish colour but keeps its material", () => {
    const catalog = { finishes: [{ id: "oak", name: "Oak", material: "wood", color: "#c9a57d" }] } as Catalog;
    expect(finishOf(catalog, { family_id: "x", finish_id: "oak", color: "#123456" })).toEqual({
      id: "oak", name: "Oak", material: "wood", color: "#123456",
    });
    expect(finishOf(catalog, { family_id: "x", finish_id: "oak", color: null })?.color).toBe("#c9a57d");
  });
});

describe("itemFromLibrary", () => {
  const piece: LibraryItem = {
    id: "p", name: "My desk", kind: "desk", family_id: "four-leg-desk", finish_id: "oak",
    color: "#7b5a3c", width_mm: 1200, depth_mm: 600, height_mm: 740,
    dimension_source: "user_confirmed", created_at: "", updated_at: "", photo: null,
  };

  it("brings the piece's own sizes, confirmation and colour", () => {
    const catalog = {
      finishes: [],
      families: [{ id: "four-leg-desk", access: [{ faces: ["front"], depth_mm: 700 }] }],
    } as unknown as Catalog;
    expect(itemFromLibrary(piece, catalog)).toEqual({
      name: "My desk", kind: "desk", width_mm: 1200, depth_mm: 600, height_mm: 740,
      dimension_source: "user_confirmed",
      access: [{ faces: ["front"], depth_mm: 700 }],
      appearance: { family_id: "four-leg-desk", finish_id: "oak", color: "#7b5a3c" },
    });
  });
});
