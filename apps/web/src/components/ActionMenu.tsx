"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

export type MenuEntry =
  | { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean }
  | "separator";

/**
 * A small menu of actions (WAI-ARIA menu): opened under its button or at the
 * pointer for a right-click. Arrow keys, Home and End move between items,
 * Escape closes and gives focus back, a click outside or Tab just closes.
 * Rendered fixed and kept inside the window.
 */
export function ActionMenu({ label, entries, at, onClose }: {
  label: string;
  entries: MenuEntry[];
  /** Where its top-left corner goes, in window coordinates; null when closed. */
  at: { x: number; y: number } | null;
  /** `restoreFocus` is true when the menu was left with the keyboard. */
  onClose: (restoreFocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Keep it inside the window, then put focus on the first item.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu || !at) return;
    const box = menu.getBoundingClientRect();
    const margin = 8;
    menu.style.left = `${Math.max(margin, Math.min(at.x, window.innerWidth - box.width - margin))}px`;
    menu.style.top = `${Math.max(margin, Math.min(at.y, window.innerHeight - box.height - margin))}px`;
    menu.querySelector<HTMLElement>("[role=menuitem]:not([disabled])")?.focus({ preventScroll: true });
  }, [at]);

  useEffect(() => {
    if (!at) return;
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose(false);
    };
    const away = () => onClose(false);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away, true);
    };
  }, [at, onClose]);

  if (!at) return null;

  const move = (event: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      event.key === "ArrowDown" ? (index >= last ? 0 : index + 1)
      : event.key === "ArrowUp" ? (index <= 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "Tab") {
      onClose(false);
    }
  };

  return (
    <div ref={ref} role="menu" aria-label={label} onKeyDown={move}
      style={{ left: at.x, top: at.y }}
      className="float-high fixed z-50 min-w-48 animate-rise p-1.5 text-sm">
      {entries.map((entry, index) =>
        entry === "separator" ? (
          <div key={`s${index}`} role="separator" className="mx-2 my-1 h-px bg-line" />
        ) : (
          <button key={entry.label} type="button" role="menuitem" tabIndex={-1} disabled={entry.disabled}
            onClick={() => {
              onClose(false);
              entry.onSelect();
            }}
            className={`flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-xs px-2.5 text-start font-medium transition-colors duration-100 outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
              entry.danger
                ? "text-conflict hover:bg-conflict-wash focus:bg-conflict-wash"
                : "text-ink hover:bg-wash focus:bg-wash"
            }`}>
            {entry.icon && <span aria-hidden className={entry.danger ? "text-conflict" : "text-muted"}>{entry.icon}</span>}
            {entry.label}
          </button>
        ),
      )}
    </div>
  );
}
