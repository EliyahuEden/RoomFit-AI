"use client";

import { useEffect, useState } from "react";

import { WallsIcon } from "@/components/icons";

import { api, messageOf, type Photo, type RoomSuggestion as Suggestion, type SuggestionAvailability } from "@/lib/api";
import type { Room } from "@/lib/scene/types";

/**
 * Stage B of photos to room (docs/10): a vision model suggests the walls,
 * doors, windows and colours. Off unless the owner turns it on; when off, it
 * says so plainly instead of offering a button that can't work, and tracing
 * the walls by hand is the way forward. A suggestion is only a draft: it opens
 * in the room builder, marked estimated, and nothing changes until the user
 * presses Done there.
 */
export function RoomSuggestion({ projectId, photos, onOpen, onTrace, quiet, emphasis }: {
  projectId: string;
  photos: Photo[];
  onOpen?: (room: Room, notes: string[]) => void;
  /** Opens the room builder to trace the walls by hand. */
  onTrace?: () => void;
  /** Only when it can be used: a measured room needs no reminder that it is off. */
  quiet?: boolean;
  /** Tracing is the next thing to do: its button leads. */
  emphasis?: boolean;
}) {
  const [state, setState] = useState<SuggestionAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Suggestion | null>(null);

  useEffect(() => {
    let active = true;
    api.roomSuggestions().then(
      (found) => {
        if (active) setState(found);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [result]);

  const ready = photos.filter((photo) => photo.status === "ready");
  const trace = onTrace && (
    <div className="space-y-1.5">
      <button type="button" className={`btn w-full justify-center ${emphasis && !state?.available ? "btn-primary" : ""}`}
        onClick={onTrace}>
        <WallsIcon /> Trace the walls
      </button>
      <p className="text-[11px] text-muted">
        Draw the outline on the plan with your photos beside it, then type the lengths you measure.
      </p>
    </div>
  );

  if (!onOpen || !state || (quiet && !state.available && !result)) return trace ?? null;
  // Photos tagged with walls first: they show the most of the room.
  const chosen = [...ready].sort((a, b) => b.walls.length - a.walls.length).slice(0, state.max_photos);
  const left = Math.max(0, state.allowed_per_month - state.used_this_month);

  const ask = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setResult(await api.suggestRoom(projectId, chosen.map((photo) => photo.id)));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="room-suggestion">
      {state.available ? (
        <div className="space-y-2 rounded-md border border-line bg-sheet p-3">
          <p className="flex items-center gap-2 text-sm font-semibold">
            Suggest the room from photos
            {state.test_service && <span className="chip min-h-5 px-2 text-[10.5px] text-muted">Test service</span>}
          </p>
          <p className="text-xs text-muted">
            {state.test_service
              ? "Test service: it always suggests the same plain room, not one read from your photos."
              : "A paid AI service looks at your photos and suggests walls, doors, windows and colours. Sizes are guesses for you to check."}{" "}
            {state.used_this_month} of {state.allowed_per_month} used this month.
          </p>
          <button type="button" className="btn btn-primary w-full justify-center"
            disabled={busy || chosen.length === 0 || left === 0}
            onClick={() => void ask()}>
            {busy ? "Looking at your photos…" : `Suggest from ${chosen.length} photo${chosen.length === 1 ? "" : "s"}`}
          </button>
          {chosen.length === 0 && <p className="text-xs text-muted">Add a photo first.</p>}
          {chosen.length > 0 && left === 0 && (
            <p className="text-xs text-muted">This month’s suggestions are used up. You can still trace the walls.</p>
          )}
          {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
          {result && (
            <div className="animate-rise space-y-2 border-t border-line pt-2 text-xs" role="status">
              <p className="font-semibold">
                {result.test_service ? "Test suggestion ready" : "Suggestion ready"}: an estimated room with{" "}
                {result.room.vertices.length} corners and {result.room.openings.length} door
                {result.room.openings.length === 1 ? "" : "s"} or windows.
              </p>
              {result.notes.length > 0 && (
                <ul className="list-disc space-y-0.5 ps-4 text-muted">
                  {result.notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
              )}
              {result.left_out.length > 0 && (
                <div>
                  <p className="text-caution">Not placed, so you can add them yourself:</p>
                  <ul className="list-disc ps-4 text-muted">
                    {result.left_out.map((item) => <li key={item.name}>{item.name}: {item.reason}</li>)}
                  </ul>
                </div>
              )}
              <button type="button" className="btn btn-primary w-full justify-center"
                onClick={() => {
                  onOpen(result.room, result.notes);
                  setResult(null);
                }}>
                Check it in the room builder
              </button>
              <p className="text-[11px] text-muted">Nothing changes until you press Done there.</p>
            </div>
          )}
        </div>
      ) : (
        // Off: a statement, not a greyed button that looks like it might work.
        <p className="flex items-start gap-2 text-xs text-muted">
          <span className="mt-px shrink-0 rounded-full bg-wash px-1.5 text-[10.5px] leading-4 font-semibold text-muted">Off</span>
          <span>{state.reason ?? "Suggesting a room from photos is off."}</span>
        </p>
      )}
      {trace}
    </div>
  );
}
