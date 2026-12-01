import { describe, expect, it } from "vitest";

import type { LayoutOption, LayoutResponse, LayoutScores } from "@/lib/api";

import { ordered, outcomeText, scoreLines, usefulKeys } from "./scores";

const scores = (over: Partial<LayoutScores> = {}): LayoutScores => ({
  open_floor_width_mm: 2000,
  open_floor_depth_mm: 1500,
  open_floor_area_mm2: 3_000_000,
  least_spare_access_mm: null,
  desk_to_window_mm: null,
  ...over,
});

const option = (label: string, over: Partial<LayoutScores> = {}) =>
  ({ label, operations: [], scores: scores(over) }) as unknown as LayoutOption;

describe("layout scores", () => {
  it("shows each measurement in the room's unit, never a blended score", () => {
    const lines = scoreLines(scores({ least_spare_access_mm: 250, desk_to_window_mm: 1200 }), "cm");
    expect(lines.map((l) => [l.label, l.value])).toEqual([
      ["Largest clear floor", "200 × 150 cm"],
      ["Least extra access space", "25 cm"],
      ["Desk to window", "120 cm"],
    ]);
  });

  it("caps spare access the way the server measures it", () => {
    const lines = scoreLines(scores({ least_spare_access_mm: 1000 }), "m");
    expect(lines[1]!.value).toBe("1 m or more");
  });

  it("leaves out measurements that don't apply", () => {
    expect(scoreLines(scores(), "cm")).toHaveLength(1);
    expect(usefulKeys([option("A")])).toEqual(["open"]);
    expect(usefulKeys([option("A", { desk_to_window_mm: 5 })])).toEqual(["open", "window"]);
  });

  it("orders by the chosen measurement, keeping ties in the server's order", () => {
    const a = option("A", { open_floor_area_mm2: 1, desk_to_window_mm: 900 });
    const b = option("B", { open_floor_area_mm2: 3, desk_to_window_mm: 300 });
    const c = option("C", { open_floor_area_mm2: 3, desk_to_window_mm: null });
    expect(ordered([a, b, c], "open").map((o) => o.label)).toEqual(["B", "C", "A"]);
    expect(ordered([a, b, c], "window").map((o) => o.label)).toEqual(["B", "A", "C"]);
  });

  it("words each outcome without overclaiming", () => {
    const base = { reasons: [], options: [] } as unknown as LayoutResponse;
    expect(outcomeText({ ...base, outcome: "none_found" })).toBe("No layout was found.");
    expect(outcomeText({ ...base, outcome: "proven_infeasible" })).toMatch(/can work/);
    expect(
      outcomeText({ ...base, outcome: "found", options: [option("A"), option("B")] }),
    ).toBe("2 different layouts found, each with no conflicts.");
  });
});
