"use client";

import Link from "next/link";

import { ApplyPreferences } from "@/features/account/usePreferences";
import type { ReactNode } from "react";

import { ArrowLeftIcon, RedoIcon, SearchIcon, UndoIcon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";

import type { Tone } from "./status";

type Props = {
  name: string;
  status: { text: string; tone: Tone };
  /** Opens the fit check. */
  onStatus?: () => void;
  /** Measured, scaled or estimated: beside the name. */
  roomStatus?: ReactNode;
  saveState: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canSave: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  /** Share and print, beside Save. */
  share?: ReactNode;
  onCommands?: () => void;
  /** The assistant is configured, so the command bar can also take a question. */
  assistant?: boolean;
};

/** The studio's one bar: where you are, what the engine says, and saving. */
export function StudioHeader(props: Props) {
  const { name, status, saveState, dirty } = props;
  return (
    // Below lg it is two rows: where you are, undo and Save; then what the engine says and Share.
    <header className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 bg-sheet/95 px-3 py-2 shadow-[0_1px_0_var(--color-line)] sm:gap-x-3 lg:flex-nowrap">
      <ApplyPreferences />
      <Link
        href="/"
        className="btn btn-quiet btn-icon order-[10]"
        aria-label="Rooms"
        data-tip="Your rooms"
        data-tip-side="bottom"
        onClick={(event) => {
          if (dirty && !window.confirm("Leave without saving your changes?")) {
            event.preventDefault();
          }
        }}
      >
        <ArrowLeftIcon size={18} />
      </Link>
      <h1 className="order-[20] min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em] lg:flex-none">{name}</h1>
      {props.roomStatus && <div className="order-[60] lg:order-[30]">{props.roomStatus}</div>}
      <span role="status" className="order-[50] min-w-0 lg:order-[40]">
        {props.onStatus ? (
          <button type="button" className="cursor-pointer rounded-full transition-[filter] duration-150 hover:brightness-95"
            onClick={props.onStatus} data-tip="Open the fit check" data-tip-side="bottom"
            aria-label={`Fit check: ${status.text}`}>
            <StatusBadge tone={status.tone} testId="fit-status">
              {status.text}
            </StatusBadge>
          </button>
        ) : (
          <StatusBadge tone={status.tone} testId="fit-status">
            {status.text}
          </StatusBadge>
        )}
      </span>

      <div className="order-[30] flex items-center gap-1 lg:order-[50] lg:ms-auto">
        <span className="me-2 hidden text-xs whitespace-nowrap text-muted md:inline" data-testid="save-state">
          {saveState}
        </span>
        {props.onCommands && (
          // The command bar: every action by name, and a question for the assistant only if there is one.
          // Named by its visible words (WCAG 2.5.3); the shortcut is shown, not read.
          <button type="button" onClick={props.onCommands}
            className="me-1 hidden h-9 w-64 cursor-pointer items-center gap-2 rounded-full bg-wash px-3 text-start text-sm text-muted transition-colors duration-150 hover:bg-line/70 hover:text-ink xl:inline-flex">
            <SearchIcon />
            <span className="min-w-0 flex-1 truncate">{props.assistant ? "Find a command or ask…" : "Find a command…"}</span>
            <kbd aria-hidden className="kbd bg-sheet">Ctrl K</kbd>
          </button>
        )}
        {props.onCommands && (
          <button type="button" className="btn btn-quiet btn-icon hidden lg:inline-flex xl:hidden"
            aria-label="Commands" data-tip="Every command (Ctrl+K)" data-tip-side="bottom"
            onClick={props.onCommands}>
            <SearchIcon size={18} />
          </button>
        )}
        <button type="button" className="btn btn-quiet btn-icon" disabled={!props.canUndo}
          aria-label="Undo" data-tip="Undo (Ctrl+Z)" data-tip-side="bottom" onClick={props.onUndo}>
          <UndoIcon size={18} />
        </button>
        <button type="button" className="btn btn-quiet btn-icon" disabled={!props.canRedo}
          aria-label="Redo" data-tip="Redo (Ctrl+Shift+Z)" data-tip-side="bottom" onClick={props.onRedo}>
          <RedoIcon size={18} />
        </button>
        <span aria-hidden className="mx-1 hidden h-6 w-px bg-line lg:block" />
      </div>
      {props.share && <div className="order-[70] ms-auto flex items-center lg:order-[60] lg:ms-0">{props.share}</div>}
      {/* Graphite only when there is something to save; otherwise a quiet word, not a dead block. */}
      <button type="button" disabled={!props.canSave}
        className={`btn order-[40] min-w-20 lg:order-[70] ${props.canSave ? "btn-primary" : "btn-quiet"}`}
        title="Save (Ctrl+S)" onClick={props.onSave}>
        Save
      </button>
      {/* Ends the first row below lg. */}
      <span aria-hidden className="order-[45] basis-full lg:hidden" />
    </header>
  );
}
