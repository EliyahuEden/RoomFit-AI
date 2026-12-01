"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AppHeader } from "@/components/AppHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PlusIcon } from "@/components/icons";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { useSession } from "@/features/account/useSession";
import { LandingPage } from "@/features/landing/LandingPage";
import { api, messageOf, type ProjectCard } from "@/lib/api";
import { LIMITS } from "@/lib/scene/types";

import { RoomCard } from "./RoomCard";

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

  if (state.status === "signed-in") {
    return (
      <div className="min-h-dvh">
        <AppHeader email={state.email} />
        <Rooms />
      </div>
    );
  }

  return (
    <LandingPage
      signedOut={state.status === "signed-out"}
      status={
        <>
          {deleted && state.status === "signed-out" && (
            <p role="status" className="mb-6 rounded-lg bg-valid-wash p-3 text-sm text-valid">
              Your account and rooms were deleted.
            </p>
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
          {state.status === "signed-out" && <SignInPrompt returnTo="/" notice={state.notice} />}
        </>
      }
    />
  );
}

function Rooms() {
  const [projects, setProjects] = useState<ProjectCard[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ProjectCard | null>(null);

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

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      setFailure(null);
      setAttempt((n) => n + 1);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const count = projects?.length ?? 0;

  return (
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-[-0.02em]">Your rooms</h1>
          {projects !== null && count > 0 && (
            <p className="mt-1 text-sm text-muted">
              {count} {count === 1 ? "room" : "rooms"}
            </p>
          )}
        </div>
        {count > 0 && (
          <Link href="/new" className="btn btn-primary">
            <PlusIcon /> New room
          </Link>
        )}
      </div>

      {failure && (
        <div role="alert" className="mb-6 rounded-lg bg-conflict-wash p-4 text-sm text-conflict">
          <p>{failure}</p>
          <button type="button" className="btn mt-3" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}

      {projects === null && !failure && (
        <ul aria-label="Loading rooms" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <li key={n} className="surface aspect-[4/3] animate-pulse bg-wash" />
          ))}
        </ul>
      )}

      {projects !== null && count === 0 && (
        <section className="surface flex flex-col items-start gap-3 p-8 sm:p-10">
          <h2 className="text-xl font-semibold">Start with one room</h2>
          <p className="max-w-prose text-muted">
            You’ll need its width, depth and ceiling height. Then add your furniture, doors and
            windows, and RoomFit checks what fits.
          </p>
          <Link href="/new" className="btn btn-primary mt-2">
            <PlusIcon /> Measure your first room
          </Link>
        </section>
      )}

      {projects !== null && count > 0 && (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <RoomCard
              key={project.id}
              project={project}
              busy={busy}
              onRename={(name) => act(() => api.renameProject(project.id, name))}
              onDuplicate={() =>
                void act(() =>
                  api.duplicateProject(
                    project.id,
                    `${project.name} copy`.slice(0, LIMITS.nameLength),
                  ),
                )
              }
              onDelete={() => setDeleting(project)}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? "room"}?`}
        confirmLabel="Delete room"
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          if (!target) return;
          void act(() => api.deleteProject(target.id)).then(() => setDeleting(null));
        }}
      >
        This permanently deletes the room, its saved versions and its suggestions. It can’t be
        undone.
      </ConfirmDialog>
    </main>
  );
}
