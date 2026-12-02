/** Prices as whole cents: exact sums, formatted only for display. */

export const CURRENCIES = ["EUR", "USD", "GBP", "ILS", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN"] as const;
export const MAX_CENTS = 100_000_000;

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export type ParsedPrice = { ok: true; cents: number | null } | { ok: false; reason: string };

/** "249", "249.99", "1,249.50" or empty (no price). Never more than two decimals. */
export function parsePrice(text: string): ParsedPrice {
  const trimmed = text.trim().replace(/[\s,]/g, "");
  if (trimmed === "") return { ok: true, cents: null };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return { ok: false, reason: "Enter an amount like 249.99." };
  const [whole, fraction = ""] = trimmed.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents > MAX_CENTS) return { ok: false, reason: "That is more than RoomFit can track." };
  return { ok: true, cents };
}

export const priceText = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? "" : (cents / 100).toFixed(2);

export type ShoppingSummary = {
  toBuy: number;
  priced: number;
  unpriced: number;
  totalCents: number;
  /** Positive when over budget; null without a budget. */
  overCents: number | null;
};

export function summarise(
  items: readonly { shopping?: { to_buy: boolean; price_cents?: number | null } | null }[],
  budgetCents: number | null | undefined,
): ShoppingSummary {
  const buying = items.filter((item) => item.shopping?.to_buy);
  const prices = buying.map((item) => item.shopping?.price_cents).filter((p): p is number => typeof p === "number");
  const totalCents = prices.reduce((sum, cents) => sum + cents, 0);
  return {
    toBuy: buying.length,
    priced: prices.length,
    unpriced: buying.length - prices.length,
    totalCents,
    overCents: budgetCents === null || budgetCents === undefined ? null : totalCents - budgetCents,
  };
}
