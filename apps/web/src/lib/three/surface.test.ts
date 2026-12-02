import { Texture } from "three";
import { describe, expect, it } from "vitest";

import { surfaceRepeat, tiled } from "./surface";

describe("surface textures", () => {
  it("repeat once per tile, at the tile's real size", () => {
    expect(surfaceRepeat(1000, 500)).toEqual([1, 2]);
    expect(surfaceRepeat(250, 2000)).toEqual([4, 0.5]);
  });

  it("tile a copy, leaving the shared image untouched", () => {
    const base = new Texture();
    const floor = tiled(base, 600, 300);
    expect(floor).not.toBe(base);
    expect(floor.repeat.x).toBeCloseTo(1000 / 600);
    expect(floor.repeat.y).toBeCloseTo(1000 / 300);
    expect(base.repeat.x).toBe(1);
  });
});
