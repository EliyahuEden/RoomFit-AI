"use client";

import { useEffect, useState } from "react";

import { api, messageOf, type Photo, type RoomSuggestion as Suggestion, type SuggestionAvailability } from "@/lib/api";
import type { Room } from "@/lib/scene/types";

/**
 * Stage B of photos to room (docs/10): a vision model suggests the walls,
 * doors, windows and colours. Off unless the owner turns it on; when off, the
 * reason is shown. A suggestion is only a draft: it opens in the room builder,
 * marked estimated, and nothing changes until the user presses Done there.
 */
export function RoomSuggestion({ projectId, photos, onOpen }: {
  projectId: string;
  photos: Photo[];
  onOpen?: (room: Room, notes: string[]) => void;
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

  if (!state || !onOpen) return null;
  const ready = photos.filter((photo) => photo.status === "ready");
  // Photos tagged with walls first: they show the most of the room.
  const chosen = [...ready].sort((a, b) => b.walls.length - a.walls.length).slice(0, state.max_photos);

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
    <div className="space-y-2 rounded-xs border border-line bg-sheet p-3" data-testid="room-suggestion">
      <p className="text-sm font-semibold">Suggest the room from photos</p>
      {!state.available ? (
        <p className="text-xs text-muted">
          {state.reason} You can still trace the room yourself with your photos beside you in
          <span className="font-medium"> Edit walls</span>.
        </p>
      ) : (
        <>
          <p className="text-xs text-muted">
            {state.test_service
              ? "Test service: it always suggests the same plain room, not one read from your photos."
              : "A paid AI service looks at your photos and suggests walls, doors, windows and colours. Sizes are guesses for you to check."}{" "}
            {state.used_this_month} of {state.allowed_per_month} used this month.
          </p>
          <button type="button" className="btn w-full justify-center" disabled={busy || chosen.length === 0}
            onClick={() => void ask()}>
            {busy ? "Looking at your photos…" : `Suggest from ${chosen.length} photo${chosen.length === 1 ? "" : "s"}`}
          </button>
          {chosen.length === 0 && <p className="text-xs text-muted">Add a photo first.</p>}
        </>
      )}
      {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
      {result && (
        <div className="space-y-2 border-t border-line pt-2 text-xs" role="status">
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
        </div>
      )}
    </div>
  );
}
