import { describe, expect, it } from "vitest";

import { formatMoney, parsePrice, summarise } from "./money";

describe("parsePrice", () => {
  it("reads whole and decimal amounts as exact cents", () => {
    expect(parsePrice("249")).toEqual({ ok: true, cents: 24900 });
    expect(parsePrice("249.9")).toEqual({ ok: true, cents: 24990 });
    expect(parsePrice("1,249.99")).toEqual({ ok: true, cents: 124999 });
    expect(parsePrice(" ")).toEqual({ ok: true, cents: null });
  });

  it("refuses what isn't a plain amount", () => {
    for (const bad of ["12.345", "-5", "abc", "1e3", "€20"]) expect(parsePrice(bad).ok).toBe(false);
    expect(parsePrice("2000000").ok).toBe(false);
  });
});

describe("summarise", () => {
  const items = [
    { shopping: { to_buy: true, price_cents: 19999 } },
    { shopping: { to_buy: true, price_cents: null } },
    { shopping: { to_buy: false, price_cents: 50000 } },
    { shopping: null },
  ];

  it("adds up only what is still to buy, and counts what has no price", () => {
    expect(summarise(items, 15000)).toEqual({
      toBuy: 2, priced: 1, unpriced: 1, totalCents: 19999, overCents: 4999,
    });
    expect(summarise(items, null).overCents).toBeNull();
  });

  it("formats in the room's currency", () => {
    expect(formatMoney(24999, "EUR")).toBe("€249.99");
    expect(formatMoney(100, "XXZ")).toMatch(/1\.00/);
  });
});
