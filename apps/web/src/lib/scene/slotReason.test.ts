import { describe, expect, it } from "vitest";

import { slotReason } from "./slotReason";

describe("slotReason", () => {
  it("turns a clearance message into the measured need", () => {
    expect(
      slotReason("Wardrobe", "Wardrobe needs 600 mm clear in front. Only 200 mm is free (limited by a wall)."),
    ).toBe("needs 600 mm, 200 mm free");
  });

  it("drops the piece's own name and the full stop", () => {
    expect(slotReason("Wardrobe", "Wardrobe stops Door at about 14° of 90°.")).toBe("stops Door at about 14° of 90°");
  });

  it("shortens a long message at a word", () => {
    const reason = slotReason("Bed", "There is no 600 mm space to walk in through Door.");
    expect(reason.endsWith("…")).toBe(true);
    expect(reason.length).toBeLessThanOrEqual(34);
    expect(reason.startsWith("There is no 600 mm space")).toBe(true);
  });
});
