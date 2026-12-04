import { describe, expect, it } from "vitest";

import { footprint } from "@/lib/scene/footprint";

import { placementOf } from "./PlanSymbol";

describe("placementOf", () => {
  it("recovers centre, turn and size from a footprint's corners", () => {
    const item = { x_mm: 1200, y_mm: 800, width_mm: 1450, depth_mm: 2050, rotation_deg: 90 };
    const at = placementOf(footprint(item));
    expect(at.x).toBeCloseTo(1200);
    expect(at.y).toBeCloseTo(800);
    expect(at.deg).toBeCloseTo(90);
    expect(at.width).toBeCloseTo(1450);
    expect(at.depth).toBeCloseTo(2050);
  });
});
