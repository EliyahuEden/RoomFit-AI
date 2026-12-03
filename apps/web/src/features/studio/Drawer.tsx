"use client";

import type { ReactNode } from "react";

import { CloseIcon } from "@/components/icons";

/**
 * A panel that floats beside the canvas. It stays mounted while hidden, so a
 * half-filled form or a search survives closing it.
 */
export function Drawer({ open, side, title, label, onClose, children, actions }: {
  open: boolean;
  side: "start" | "end";
  title: ReactNode;
  /** The drawer's accessible name. */
  label: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <aside aria-label={label} hidden={!open}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !(event.target instanceof HTMLInputElement)) {
          event.stopPropagation();
          onClose();
        }
      }}
      className={`float flex min-h-0 w-full shrink-0 flex-col max-lg:order-4 lg:w-[22rem] ${
        side === "start" ? "animate-drawer-start" : "animate-drawer-end"
      }`}>
      <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line ps-4 pe-1.5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
        {actions}
        <button type="button" className="btn btn-quiet btn-icon" aria-label={`Close ${label.toLowerCase()}`}
          data-tip="Close" data-tip-side="bottom" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}
