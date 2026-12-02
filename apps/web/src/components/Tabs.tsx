"use client";

import { useId, useRef, type ReactNode } from "react";

export type TabSpec<T extends string> = { value: T; label: string; icon?: ReactNode; badge?: ReactNode };

/**
 * WAI-ARIA tabs with arrow-key navigation. Panels stay mounted (hidden), so
 * half-typed fields survive switching tabs.
 */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panels,
}: {
  label: string;
  tabs: TabSpec<T>[];
  value: T;
  onChange: (value: T) => void;
  panels: Record<T, ReactNode>;
}) {
  const base = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const move = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next]!;
    onChange(tab.value);
    refs.current[tab.value]?.focus();
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div role="tablist" aria-label={label}
        className="flex shrink-0 gap-0 overflow-x-auto border-b border-line px-1 [scrollbar-width:none]">
        {tabs.map((tab, index) => {
          const selected = tab.value === value;
          return (
            <button
              key={tab.value}
              ref={(node) => {
                refs.current[tab.value] = node;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${tab.value}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${tab.value}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.value)}
              onKeyDown={(event) => move(event, index)}
              className={`-mb-px inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-2 text-sm font-medium transition-colors duration-150 ${
                selected
                  ? "border-accent text-ink"
                  : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {tab.icon}
              {tab.label}
              {tab.badge}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.value}
          role="tabpanel"
          id={`${base}-panel-${tab.value}`}
          aria-labelledby={`${base}-tab-${tab.value}`}
          hidden={tab.value !== value}
          className="min-h-0 flex-1 overflow-y-auto p-4"
        >
          {panels[tab.value]}
        </div>
      ))}
    </div>
  );
}
