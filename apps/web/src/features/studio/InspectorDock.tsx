"use client";

import { useId, useRef, type ReactNode } from "react";

import { CloseIcon } from "@/components/icons";

export type DockTab<T extends string> = {
  value: T;
  label: string;
  /** A longer title for the open drawer. */
  title: string;
  icon: ReactNode;
  badge?: ReactNode;
};

/**
 * The studio's details, docked at the canvas edge: a vertical strip of tabs
 * (WAI-ARIA, arrow keys move between them) and a drawer that opens beside it
 * only when asked for. Every panel stays mounted while hidden, so half-typed
 * fields and lists survive switching or closing.
 */
export function InspectorDock<T extends string>({
  tabs,
  value,
  open,
  onChange,
  onClose,
  panels,
  override,
}: {
  tabs: DockTab<T>[];
  value: T;
  open: boolean;
  /** Choosing a tab also opens the drawer. */
  onChange: (value: T) => void;
  onClose: () => void;
  panels: Record<T, ReactNode>;
  /** Shown in the drawer instead of the tabs' panels (a preview under review). */
  override?: ReactNode;
}) {
  const base = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const current = tabs.find((tab) => tab.value === value)!;
  const showing = open || override !== undefined;

  const move = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowDown" || event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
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
    <div className="flex min-h-0 shrink-0 flex-col gap-2 max-lg:contents lg:flex-row">
      <aside aria-label="Details" hidden={!showing}
        onKeyDown={(event) => {
          if (event.key === "Escape" && override === undefined
            && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
            event.stopPropagation();
            onClose();
          }
        }}
        className="float flex min-h-0 w-full animate-drawer-end flex-col max-lg:order-5 lg:order-1 lg:w-[23rem]">
        {override !== undefined ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{override}</div>
        ) : (
          <>
            <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line ps-4 pe-1.5">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{current.title}</h2>
              <button type="button" className="btn btn-quiet btn-icon" aria-label="Close details"
                data-tip="Close" data-tip-side="bottom" onClick={onClose}>
                <CloseIcon />
              </button>
            </div>
            {tabs.map((tab) => (
              <div key={tab.value} role="tabpanel" id={`${base}-panel-${tab.value}`}
                aria-labelledby={`${base}-tab-${tab.value}`} hidden={tab.value !== value}
                className="min-h-0 flex-1 overflow-y-auto p-4">
                {panels[tab.value]}
              </div>
            ))}
          </>
        )}
      </aside>
      <div role="tablist" aria-label="Details" aria-orientation="vertical"
        className="float flex shrink-0 items-center gap-1 overflow-x-auto p-1.5 max-lg:order-3 lg:order-2 lg:flex-col lg:self-start lg:overflow-visible">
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
              aria-expanded={selected && open && override === undefined}
              tabIndex={selected ? 0 : -1}
              // Named explicitly: the tooltip's generated text must not join the name.
              aria-label={tab.label}
              // The open drawer shows this title already; a tip saying it again would sit on its first field.
              data-tip={selected && open && override === undefined ? undefined : tab.title}
              data-tip-side="start"
              onClick={() => onChange(tab.value)}
              onKeyDown={(event) => move(event, index)}
              className={`relative flex min-h-12 w-[4.25rem] shrink-0 max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-sm text-[11px] font-medium transition-colors duration-150 ${
                selected && open && override === undefined
                  ? "bg-accent text-sheet"
                  : "text-ink/70 hover:bg-ink/7 hover:text-ink"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && <span className="absolute top-0.5 end-0.5">{tab.badge}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
