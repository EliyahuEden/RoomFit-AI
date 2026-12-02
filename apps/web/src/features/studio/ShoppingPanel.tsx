"use client";

import { useState } from "react";

import { CautionIcon, ConflictIcon } from "@/components/icons";
import { CURRENCIES, formatMoney, parsePrice, priceText, summarise } from "@/lib/money";
import type { Budget, Item } from "@/lib/scene/types";

type Props = {
  items: Item[];
  budget: Budget | null;
  conflictIds: Set<string>;
  onItem: (id: string, shopping: Item["shopping"]) => void;
  onBudget: (budget: Budget | null) => void;
  onSelect: (id: string) => void;
};

const DEFAULT_CURRENCY = "EUR";

/**
 * What is still to buy, what it costs against the budget, and what to check
 * first: a piece whose sizes aren't measured, or that doesn't fit yet.
 */
export function ShoppingPanel({ items, budget, conflictIds, onItem, onBudget, onSelect }: Props) {
  const currency = budget?.currency ?? DEFAULT_CURRENCY;
  const summary = summarise(items, budget?.amount_cents);
  const buying = items.filter((item) => item.shopping?.to_buy);
  const unsure = buying.filter((item) => item.dimension_source === "unconfirmed");
  const misfits = buying.filter((item) => conflictIds.has(item.id));

  return (
    <div className="space-y-6">
      <section aria-labelledby="budget-title" className="space-y-2">
        <h2 id="budget-title" className="section-title">Budget</h2>
        <div className="grid grid-cols-[6rem_1fr] gap-1.5">
          <label className="block">
            <span className="label">Currency</span>
            <select className="field" value={currency}
              onChange={(event) => onBudget({ currency: event.target.value, amount_cents: budget?.amount_cents ?? null })}>
              {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          <PriceField label="Budget" cents={budget?.amount_cents ?? null}
            onCommit={(amount_cents) => onBudget({ currency, amount_cents })} />
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-sm" data-testid="shopping-total">
          <div className="bg-sheet px-3 py-2">
            <dt className="text-xs text-muted">To buy</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(summary.totalCents, currency)}</dd>
            {summary.unpriced > 0 && <dd className="text-xs text-muted">+ {summary.unpriced} without a price</dd>}
          </div>
          <div className="bg-sheet px-3 py-2">
            <dt className="text-xs text-muted">{summary.overCents !== null && summary.overCents > 0 ? "Over budget" : "Left"}</dt>
            <dd className={`font-semibold tabular-nums ${summary.overCents !== null && summary.overCents > 0 ? "text-conflict" : ""}`}>
              {summary.overCents === null ? "No budget set" : formatMoney(Math.abs(summary.overCents), currency)}
            </dd>
          </div>
        </dl>
      </section>

      {(unsure.length > 0 || misfits.length > 0) && (
        <section aria-label="Before you buy" className="space-y-1.5 rounded-lg bg-caution-wash p-3 text-sm">
          <p className="font-semibold text-caution">Before you buy</p>
          {misfits.map((item) => (
            <p key={`fit-${item.id}`} className="flex gap-1.5 text-conflict">
              <span className="mt-0.5 shrink-0"><ConflictIcon size={14} /></span>
              <span><button type="button" className="underline underline-offset-2" onClick={() => onSelect(item.id)}>{item.name}</button> doesn’t fit yet.</span>
            </p>
          ))}
          {unsure.map((item) => (
            <p key={`size-${item.id}`} className="flex gap-1.5 text-caution">
              <span className="mt-0.5 shrink-0"><CautionIcon size={14} /></span>
              <span><button type="button" className="underline underline-offset-2" onClick={() => onSelect(item.id)}>{item.name}</button>: check the product’s real sizes and confirm them.</span>
            </p>
          ))}
        </section>
      )}

      <section aria-labelledby="list-title" className="space-y-2">
        <h2 id="list-title" className="section-title">Furniture</h2>
        {items.length === 0 && <p className="text-sm text-muted">Add furniture to the room first.</p>}
        <ul className="divide-y divide-line" data-testid="shopping-list">
          {items.map((item) => {
            const shopping = item.shopping ?? { to_buy: false, price_cents: null };
            return (
              <li key={item.id} className="grid grid-cols-[1fr_6.5rem] items-end gap-2 py-2">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-(--color-accent)" checked={shopping.to_buy}
                    aria-label={`${item.name} is still to buy`}
                    onChange={(event) => onItem(item.id, { ...shopping, to_buy: event.target.checked })} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.name}</span>
                    <span className="text-xs text-muted">{shopping.to_buy ? "To buy" : "Have it"}</span>
                  </span>
                </label>
                <PriceField label={`Price of ${item.name}`} hideLabel cents={shopping.price_cents ?? null}
                  onCommit={(price_cents) => onItem(item.id, { ...shopping, price_cents })} />
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">Prices are for your own planning. They appear on shared links and printed plans.</p>
      </section>
    </div>
  );
}

function PriceField({ label, cents, onCommit, hideLabel = false }: {
  label: string;
  cents: number | null;
  onCommit: (cents: number | null) => void;
  hideLabel?: boolean;
}) {
  const [text, setText] = useState(priceText(cents));
  const [shown, setShown] = useState(cents);
  const [error, setError] = useState<string | null>(null);
  // A change from elsewhere (undo, another field) replaces what is shown.
  if (shown !== cents) {
    setShown(cents);
    setText(priceText(cents));
    setError(null);
  }
  const commit = () => {
    const parsed = parsePrice(text);
    if (!parsed.ok) return setError(parsed.reason);
    setError(null);
    if (parsed.cents !== cents) onCommit(parsed.cents);
  };
  return (
    <label className="block">
      <span className={hideLabel ? "sr-only" : "label"}>{label}</span>
      <input className="field text-end tabular-nums" inputMode="decimal" autoComplete="off" value={text}
        placeholder="Price" aria-invalid={Boolean(error)}
        onChange={(event) => setText(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />
      {error && <span role="alert" className="mt-1 block text-xs text-conflict">{error}</span>}
    </label>
  );
}
