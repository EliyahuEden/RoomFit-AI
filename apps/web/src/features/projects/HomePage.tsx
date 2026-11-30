"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { SignInPrompt } from "@/features/account/SignInPrompt";
import { signOut, useSession } from "@/features/account/useSession";
import { api, messageOf } from "@/lib/api";
import type { ProjectSummary } from "@/lib/scene/types";

import { RoomForm } from "./RoomForm";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const never = () => () => {};

/** True just after account deletion. The server render never shows the notice. */
const useAccountDeleted = () =>
  useSyncExternalStore(
    never,
    () => new URLSearchParams(window.location.search).get("account") === "deleted",
    () => false,
  );

export function HomePage() {
  const { state, retry } = useSession();
  const deleted = useAccountDeleted();

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <header className="mb-10 border-b border-line pb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="eyebrow">RoomFit AI · local development build</p>
          {state.status === "signed-in" && (
            <nav aria-label="Account" className="flex items-center gap-3 text-sm">
              <span className="text-muted">{state.email}</span>
              <Link href="/account" className="btn">
                Account
              </Link>
              <button type="button" className="btn" onClick={() => void signOut()}>
                Sign out
              </button>
            </nav>
          )}
        </div>
        <h1 className="font-display max-w-2xl text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl">
          Know what fits before you move it.
        </h1>
        <p className="mt-4 max-w-xl text-muted">
          Enter your room’s real measurements, place your furniture, and check collisions, door
          swings, access space and walking routes in plan and in 3D.
        </p>
      </header>

      {deleted && state.status === "signed-out" && (
        <p role="status" className="mb-6 rounded-md bg-accent-wash p-3 text-sm text-accent">
          Your account and rooms were deleted.
        </p>
      )}

      {state.status === "loading" && <p className="text-muted">Loading…</p>}
      {state.status === "error" && (
        <div role="alert" className="max-w-md rounded-md bg-conflict-wash p-4 text-sm text-conflict">
          <p>{state.message}</p>
          <button type="button" className="btn mt-3" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {state.status === "signed-out" && <SignInPrompt returnTo="/" notice={state.notice} />}
      {state.status === "signed-in" && <Rooms />}
    </div>
  );
}

function Rooms() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.projects().then(
      (result) => {
        if (!active) return;
        setProjects(result);
        setFailure(null);
      },
      (error) => active && setFailure(messageOf(error)),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <section aria-labelledby="new-room">
        <h2 id="new-room" className="font-display mb-5 text-xl font-semibold">
          Measure a new room
        </h2>
        <RoomForm />
      </section>

      <section aria-labelledby="your-rooms">
        <h2 id="your-rooms" className="font-display mb-5 text-xl font-semibold">
          Your rooms
        </h2>
        {failure ? (
          <div role="alert" className="rounded-md bg-conflict-wash p-4 text-sm text-conflict">
            <p>{failure}</p>
            <button type="button" className="btn mt-3" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </div>
        ) : projects === null ? (
          <p className="text-sm text-muted">Loading your rooms…</p>
        ) : projects.length === 0 ? (
          <p className="rounded-md border border-dashed border-line p-4 text-sm text-muted">
            No rooms yet. Create one to start placing furniture.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={`/studio/${project.id}`}
                  className="flex items-baseline justify-between gap-4 px-1 py-3 transition-colors duration-150 hover:bg-wash"
                >
                  <span className="min-w-0 truncate font-medium">{project.name}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {dateFormat.format(new Date(project.updated_at))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
