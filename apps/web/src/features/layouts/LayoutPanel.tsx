"use client";

import { useState } from "react";

import { api, isSignedOut, messageOf, type LayoutResponse } from "@/lib/api";
import type { Item } from "@/lib/scene/types";

type Props = {
  projectId: string;
  revision: number;
  items: Item[];
  /** Why options can't be asked for right now, if they can't. */
  blocked: string | null;
  onResult: (result: LayoutResponse, seed: number) => void;
};

/** "Arrange for me": deterministic layout options, no AI and no cost. */
export function LayoutPanel({ projectId, revision, items, blocked, onResult }: Props) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const movable = items.filter((item) => !item.locked && item.kind !== "rug");
  const kept = items.length - movable.length;

  const ask = async () => {
    setBusy(true);
    setFailure(null);
    try {
      onResult(await api.layouts(projectId, revision, 0), 0);
    } catch (error) {
      setFailure(
        isSignedOut(error)
          ? "You’ve been signed out. Sign in again in another tab, then retry."
          : messageOf(error),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="layouts-title" className="space-y-2" data-testid="layout-panel">
      <h2 id="layouts-title" className="section-title">
        Arrange for me
      </h2>
      <p className="text-xs text-muted">
        Works out up to three layouts for your furniture and checks each one. Nothing changes until
        you choose one and apply it. This runs on RoomFit itself: no AI, no cost.
      </p>
      {movable.length > 0 && (
        <p className="text-xs text-muted">
          Moves {movable.length} {movable.length === 1 ? "piece" : "pieces"}
          {kept > 0 && `. ${kept} locked or rug ${kept === 1 ? "item stays" : "items stay"} put`}.
        </p>
      )}
      {blocked && <p className="text-xs text-caution">{blocked}</p>}
      <button
        type="button"
        // The studio's one oak action: the warm accent that carries the brand inside the app.
        className="btn btn-accent w-full"
        disabled={busy || blocked !== null || movable.length === 0}
        onClick={() => void ask()}
      >
        {busy ? "Working out layouts…" : "Show layout options"}
      </button>
      {busy && <p className="text-xs text-muted" role="status">This can take up to 10 seconds.</p>}
      {movable.length === 0 && (
        <p className="text-xs text-muted">Add furniture, or unlock some, to get layout options.</p>
      )}
      {failure && (
        <p role="alert" className="text-xs text-conflict">
          {failure}
        </p>
      )}
    </section>
  );
}
