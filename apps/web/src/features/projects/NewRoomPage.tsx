"use client";

import Link from "next/link";

import { AppHeader } from "@/components/AppHeader";
import { ArrowLeftIcon } from "@/components/icons";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { useSession } from "@/features/account/useSession";

import { RoomForm } from "./RoomForm";

export function NewRoomPage({ fromPhotos = false }: { fromPhotos?: boolean }) {
  const { state, retry } = useSession();
  return (
    <div className="min-h-dvh">
      <AppHeader email={state.status === "signed-in" ? state.email : undefined} />
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <Link href="/" className="btn btn-quiet mb-6 -ms-3">
          <ArrowLeftIcon /> Your rooms
        </Link>
        <h1 className="font-display text-4xl font-medium tracking-[-0.02em]">
          {fromPhotos ? "Start a room from photos" : "Measure a new room"}
        </h1>
        {fromPhotos ? (
          <div className="mt-2 mb-8 max-w-prose space-y-2 text-muted">
            <p>
              Enter rough sizes now and add photos of the room on the next screen, to look at
              while you plan. RoomFit doesn’t measure anything from photos.
            </p>
            <p>
              The room stays marked as estimated, and can’t pass all checks, until you measure the
              walls and the ceiling and confirm them.{" "}
              <Link href="/new" className="text-ink underline underline-offset-4">
                I have measurements
              </Link>
            </p>
          </div>
        ) : (
          <p className="mt-2 mb-8 max-w-prose text-muted">
            Measure wall to wall at floor level. You can add doors, windows and furniture next,
            and change these measurements later.{" "}
            <Link href="/new?from=photos" className="text-ink underline underline-offset-4">
              No measurements yet? Start from photos
            </Link>
          </p>
        )}
        {state.status === "signed-in" && (
          <div className="surface p-6 sm:p-8">
            {/* Remounted on switching, so estimates never carry over as measurements. */}
            <RoomForm key={String(fromPhotos)} estimated={fromPhotos} />
          </div>
        )}
        {state.status === "signed-out" && (
          <SignInPrompt returnTo={fromPhotos ? "/new?from=photos" : "/new"} notice={state.notice} />
        )}
        {state.status === "loading" && <p className="text-muted">Loading…</p>}
        {state.status === "error" && (
          <div role="alert" className="rounded-lg bg-conflict-wash p-4 text-sm text-conflict">
            <p>{state.message}</p>
            <button type="button" className="btn mt-3" onClick={retry}>
              Try again
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
