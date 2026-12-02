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
    expect(finishOf(catalog, { family_id: "x", finish_id: "oak", color: "#123456", accent_color: null })).toEqual({
      id: "oak", name: "Oak", material: "wood", color: "#123456",
    });
    expect(finishOf(catalog, { family_id: "x", finish_id: "oak", color: null, accent_color: null })?.color).toBe("#c9a57d");
  });
});

describe("itemFromLibrary", () => {
  const piece: LibraryItem = {
    id: "p", name: "My desk", kind: "desk", family_id: "four-leg-desk", finish_id: "oak",
    color: "#7b5a3c", accent_color: "#222222", width_mm: 1200, depth_mm: 600, height_mm: 740,
    dimension_source: "user_confirmed", created_at: "", updated_at: "", photo: null, model: null,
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
      appearance: {
        family_id: "four-leg-desk", finish_id: "oak", color: "#7b5a3c", accent_color: "#222222", model: null,
      },
    });
  });

  const model = {
    id: "m", source: "upload" as const, status: "ready" as const, test_model: false, front_deg: 90 as const,
    params: null, model_bytes: 100, triangles: 12, failure: null, created_at: "", approved_at: "2026-12-02",
  };

  it("an approved model goes with the piece, turned as the user set it", () => {
    expect(itemFromLibrary({ ...piece, model }, null).appearance.model).toEqual({
      asset_id: "m", kind: "glb", front_deg: 90, params: null,
    });
  });

  it("a model not yet approved, or not ready, stays in the library", () => {
    expect(itemFromLibrary({ ...piece, model: { ...model, approved_at: null } }, null).appearance.model).toBeNull();
    expect(itemFromLibrary({ ...piece, model: { ...model, status: "failed" } }, null).appearance.model).toBeNull();
  });

  it("a built model carries its choices", () => {
    const params = {
      fronts: "doors" as const, columns: 2, rows: 1, base: "plinth" as const, handle: "knob" as const,
      body_color: "#ffffff", front_color: null, accent_color: null,
    };
    const look = itemFromLibrary({ ...piece, model: { ...model, source: "built", front_deg: 0, params } }, null)
      .appearance.model;
    expect(look).toEqual({ asset_id: "m", kind: "built", front_deg: 0, params });
  });
});

describe("a second colour", () => {
  it("replaces only the structural parts", async () => {
    const { surfaceOf } = await import("./three/materials");
    expect(surfaceOf("shade", "#c9a57d", "wood", null, "#222222").color).toBe("#222222");
    expect(surfaceOf("main", "#c9a57d", "wood", null, "#222222").color).toBe("#c9a57d");
    expect(surfaceOf("light", "#c9a57d", "wood", null, "#222222").color).not.toBe("#222222");
    expect(surfaceOf("bedding", "#c9a57d", "wood", null, "#222222").color).toBe("#f2eee6");
  });

  it("keeps the usual darker shade without one", async () => {
    const { mix, surfaceOf } = await import("./three/materials");
    expect(surfaceOf("shade", "#c9a57d", "wood").color).toBe(mix("#c9a57d", "#000000", 0.22));
  });
});

