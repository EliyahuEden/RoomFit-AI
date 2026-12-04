import { describe, expect, it } from "vitest";

import { nextCleared } from "./useCleared";

describe("nextCleared", () => {
  it("names a piece whose conflict cleared", () => {
    expect(nextCleared(new Set(["wardrobe", "desk"]), new Set(["desk"]), [])).toEqual(["wardrobe"]);
  });

  it("keeps earlier ones and adds new ones once", () => {
    expect(nextCleared(new Set(["desk"]), new Set<string>(), ["wardrobe"])).toEqual(["wardrobe", "desk"]);
  });

  it("forgets a cleared piece that comes back into conflict", () => {
    expect(nextCleared(new Set<string>(), new Set(["wardrobe"]), ["wardrobe"])).toEqual([]);
  });
});
