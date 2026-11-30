"use client";

import Link from "next/link";

import { AppHeader } from "@/components/AppHeader";
import { ArrowLeftIcon } from "@/components/icons";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { useSession } from "@/features/account/useSession";

import { RoomForm } from "./RoomForm";

export function NewRoomPage() {
  const { state, retry } = useSession();
  return (
    <div className="min-h-dvh">
      <AppHeader email={state.status === "signed-in" ? state.email : undefined} />
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <Link href="/" className="btn btn-quiet mb-6 -ms-3">
          <ArrowLeftIcon /> Your rooms
        </Link>
        <h1 className="font-display text-4xl font-medium tracking-[-0.02em]">
          Measure a new room
        </h1>
        <p className="mt-2 mb-8 max-w-prose text-muted">
          Measure wall to wall at floor level. You can add doors, windows and furniture next,
          and change these measurements later.
        </p>
        {state.status === "signed-in" && (
          <div className="surface p-6 sm:p-8">
            <RoomForm />
          </div>
        )}
        {state.status === "signed-out" && <SignInPrompt returnTo="/new" notice={state.notice} />}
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
