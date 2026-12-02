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
};

export function StudioHeader(props: Props) {
  const { name, status, saveState, dirty } = props;
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t-4 border-b border-t-band border-b-line bg-sheet px-4 py-2">
      <ApplyPreferences />
      <Link
        href="/"
        className="btn btn-quiet -ms-2"
        onClick={(event) => {
          if (dirty && !window.confirm("Leave without saving your changes?")) {
            event.preventDefault();
          }
        }}
      >
        <ArrowLeftIcon /> Rooms
      </Link>
      <h1 className="min-w-0 truncate text-base font-semibold">{name}</h1>
      <span role="status">
        <StatusBadge tone={status.tone} testId="fit-status">
          {status.text}
        </StatusBadge>
      </span>

      <div className="ms-auto flex flex-wrap items-center gap-1.5">
        <span className="me-1 text-xs text-muted" data-testid="save-state">
          {saveState}
        </span>
        {props.onCommands && (
          <button type="button" className="btn btn-quiet hidden lg:inline-flex" title="Commands (Ctrl+K)"
            onClick={props.onCommands}>
            <SearchIcon /> <kbd className="text-xs text-muted">Ctrl K</kbd>
          </button>
        )}
        <button type="button" className="btn btn-quiet" disabled={!props.canUndo}
          title="Undo (Ctrl+Z)" onClick={props.onUndo}>
          <UndoIcon /> Undo
        </button>
        <button type="button" className="btn btn-quiet" disabled={!props.canRedo}
          title="Redo (Ctrl+Shift+Z)" onClick={props.onRedo}>
          <RedoIcon /> Redo
        </button>
        {props.share}
        <button type="button" className="btn btn-primary" disabled={!props.canSave}
          title="Save (Ctrl+S)" onClick={props.onSave}>
          Save
        </button>
      </div>
    </header>
  );
}
