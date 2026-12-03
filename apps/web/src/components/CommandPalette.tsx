"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { SearchIcon } from "./icons";

export type Command = {
  id: string;
  label: string;
  /** Shown on the right, e.g. a keyboard shortcut. */
  hint?: string;
  group: string;
  run: () => void;
};

const normalise = (text: string) => text.toLocaleLowerCase().normalize("NFKD");

/** Every typed word must appear in the label or group. */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const text = normalise(`${command.label} ${command.group}`);
    return words.every((word) => text.includes(word));
  });
}

/**
 * Ctrl+K (⌘K) finds any action by name. A native <dialog> keeps focus inside
 * and closes on Escape; arrow keys move, Enter runs.
 */
export function CommandPalette({
  open,
  commands,
  onClose,
  onAsk,
}: {
  open: boolean;
  commands: readonly Command[];
  onClose: () => void;
  /**
   * Given only when an assistant is really there: whatever was typed can be
   * handed to it, as the last choice under the matching commands.
   */
  onAsk?: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const shown = useMemo(() => {
    const found = filterCommands(commands, query);
    const text = query.trim();
    if (!onAsk || !text) return found;
    return [...found, { id: "ask", group: "Assistant", label: `Ask the assistant: “${text}”`, run: () => onAsk(text) }];
  }, [commands, query, onAsk]);
  const current = Math.min(active, Math.max(0, shown.length - 1));

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    setQuery("");
    setActive(0);
    command.run();
  };

  return (
    <dialog ref={dialog} aria-label="Commands" onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop (the dialog itself, outside the panel) closes it.
        if (event.target === dialog.current) onClose();
      }}
      className="mx-auto mt-[12vh] w-[min(34rem,calc(100vw-2rem))] rounded-sm border border-line bg-sheet p-0 text-ink shadow-float backdrop:bg-ink/30">
      {open && (
        <div>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <span className="text-muted"><SearchIcon /></span>
            <input autoFocus value={query} placeholder={onAsk ? "Type a command, or ask the assistant…" : "Type a command…"}
              role="combobox" aria-expanded="true" aria-controls={listId}
              aria-activedescendant={shown[current] ? `${listId}-${shown[current]!.id}` : undefined}
              className="h-12 w-full bg-transparent text-sm outline-none"
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((current + 1) % Math.max(1, shown.length));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((current - 1 + shown.length) % Math.max(1, shown.length));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  run(shown[current]);
                }
              }} />
          </div>
          <ul id={listId} role="listbox" aria-label="Matching commands" className="max-h-[50vh] overflow-y-auto p-1.5">
            {shown.map((command, index) => (
              <li key={command.id} id={`${listId}-${command.id}`} role="option"
                aria-selected={index === current}
                onMouseEnter={() => setActive(index)}
                onClick={() => run(command)}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-xs px-2.5 py-2 text-sm aria-selected:bg-wash">
                <span>
                  {command.label}
                  <span className="ms-2 text-xs text-muted">{command.group}</span>
                </span>
                {command.hint && <kbd className="text-xs text-muted">{command.hint}</kbd>}
              </li>
            ))}
            {shown.length === 0 && <li className="px-2.5 py-3 text-sm text-muted">No matching command.</li>}
          </ul>
        </div>
      )}
    </dialog>
  );
}
