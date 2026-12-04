"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Wordmark } from "@/components/AppHeader";
import { RoomSheet } from "@/features/sheet/RoomSheet";
import { api, ApiError, messageOf, type SharedRoom } from "@/lib/api";

const RoomView3D = dynamic(() => import("@/features/studio/RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading the 3D view…</p>,
});

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export function SharedRoomPage({ token }: { token: string }) {
  const [room, setRoom] = useState<SharedRoom | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [show3d, setShow3d] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.sharedRoom(token).then(
      (result) => active && setRoom(result),
      (error) => {
        if (!active) return;
        const gone = error instanceof ApiError && [404, 422].includes(error.status);
        setFailure(gone ? "This link doesn’t work. It may have expired or been turned off." : messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-dvh">
      <header className="no-print band">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-3 sm:px-8">
          <Wordmark />
          <span className="rounded-full bg-band-text/12 px-2.5 py-0.5 text-xs font-medium text-band-muted">
            Shared, read-only
          </span>
          {room && (
            <div className="ms-auto flex gap-1.5">
              <button type="button" className="btn btn-band" aria-pressed={show3d}
                onClick={() => setShow3d((value) => !value)}>
                {show3d ? "Hide 3D" : "View in 3D"}
              </button>
              <button type="button" className="btn btn-band" onClick={() => window.print()}>
                Print
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        {failure && (
          <div className="mx-auto max-w-md space-y-4 py-16 text-center">
            <h1 className="display text-3xl">Link not working</h1>
            <p className="text-muted">{failure}</p>
            <p className="text-sm text-muted">Ask the person who shared it for a new link.</p>
            <Link href="/" className="btn">About RoomFit</Link>
          </div>
        )}
        {!room && !failure && <p className="text-muted">Loading the room…</p>}
        {room && (
          <div className="space-y-6">
            {show3d && (
              <div className="no-print float h-[60vh] overflow-hidden">
                <RoomView3D scene={room.scene} selectedId={selected}
                  conflictIds={new Set(room.report.issues.filter((i) => i.severity === "error").flatMap((i) => i.item_ids))}
                  conflicts={room.report.issues.filter((i) => i.severity === "error")}
                  onSelect={setSelected} />
              </div>
            )}
            <RoomSheet name={room.name} revision={room.revision} scene={room.scene} report={room.report}
              note={`shared ${formatDate(room.shared_at)}, link works until ${formatDate(room.expires_at)}`} />
            <p className="no-print border-t border-line pt-4 text-sm text-muted">
              Made with RoomFit, which checks real measurements: collisions, door swings, access
              space and walking routes. <Link href="/" className="text-accent underline">Plan your own room</Link>
            </p>
          </div>
        )}
      </main>
      <footer className="mx-auto max-w-5xl px-5 pb-8 text-xs text-muted sm:px-8 print:hidden">
        <a href="/privacy" className="underline underline-offset-4 hover:text-ink">Privacy</a>
      </footer>
    </div>
  );
}
