import { describe, expect, it } from "vitest";

import { formatRunCost } from "./AssistantPanel";

describe("assistant run cost", () => {
  it("never shows a paid run as $0.000", () => {
    expect(formatRunCost(0)).toBe("$0");
    expect(formatRunCost(420)).toBe("under $0.001");
    expect(formatRunCost(1_000)).toBe("$0.001");
    expect(formatRunCost(12_345)).toBe("$0.012");
  });
});
