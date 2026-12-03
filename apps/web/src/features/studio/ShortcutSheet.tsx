"use client";

import { useEffect, useRef } from "react";

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: "Anywhere in the studio",
    keys: [
      ["Ctrl K", "Find any command"],
      ["Ctrl S", "Save"],
      ["Ctrl Z / Ctrl Shift Z", "Undo / redo"],
      ["Ctrl D", "Duplicate the selected piece"],
      ["L", "Lock or unlock the selected piece"],
      ["[  ]", "Turn the selected piece 15°"],
      ["Esc", "Cancel a drag or placing, clear the selection"],
      ["?", "This list"],
    ],
  },
  {
    title: "On the plan",
    keys: [
      ["Arrow keys", "Move 10 mm (Shift 100 mm, Alt 1 mm)"],
      ["R / Shift R", "Turn 90° right / left"],
      ["Delete", "Remove the selected piece"],
      ["+ / − / 0", "Zoom in, out, fit the room"],
    ],
  },
  {
    title: "While dragging",
    keys: [
      ["Alt", "Skip snapping and rounding"],
      ["Round handle", "Turn: 15° steps, Shift 45°, Ctrl 90°"],
      ["Square handles", "Resize from that edge"],
      ["Door or window", "Slide along its wall or onto another"],
    ],
  },
  {
    title: "Editing walls",
    keys: [
      ["Tab", "Go from wall to wall and corner to corner"],
      ["Arrow keys", "Move the wall or corner 10 mm (Shift 100 mm)"],
      ["Enter", "Type the wall's length; with Niche, add one in its middle"],
      ["+", "Add a corner in the middle of the wall"],
      ["Delete", "Remove the selected corner"],
    ],
  },
  {
    title: "In 3D",
    keys: [
      ["Drag the arrows", "Move the selected piece on the floor"],
      ["Drag the ring", "Turn it, in 15° steps"],
      ["Drag elsewhere", "Orbit; scroll to zoom"],
    ],
  },
];

/** Every keyboard shortcut and pointer gesture in the studio, on one sheet. */
export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="shortcuts-title"
      className="m-auto w-[min(40rem,calc(100%-2rem))] rounded-sm border border-line bg-sheet p-0 text-ink shadow-float backdrop:bg-ink/30"
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}>
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 id="shortcuts-title" className="text-lg font-semibold">Shortcuts and gestures</h2>
        <button type="button" className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      <div className="grid gap-5 p-5 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="section-title mb-2">{group.title}</h3>
            <dl className="space-y-1.5 text-sm">
              {group.keys.map(([key, what]) => (
                <div key={key} className="flex items-baseline justify-between gap-3">
                  <dt><kbd className="rounded border border-line bg-wash px-1.5 py-0.5 font-mono text-xs">{key}</kbd></dt>
                  <dd className="text-end text-muted">{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
