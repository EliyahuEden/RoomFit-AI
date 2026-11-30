"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AppHeader, Wordmark } from "@/components/AppHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PlusIcon } from "@/components/icons";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { useSession } from "@/features/account/useSession";
import { api, messageOf, type ProjectCard } from "@/lib/api";
import { LIMITS } from "@/lib/scene/types";

import { PlanThumbnail, type ThumbnailPlan } from "./PlanThumbnail";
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
    <div className="min-h-dvh">
      <header className="mx-auto max-w-6xl px-5 py-5 sm:px-8">
        <Wordmark />
      </header>
      <main className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-8 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:pt-16">
        <div className="max-w-xl">
          <h1 className="font-display text-5xl leading-[1.02] font-medium tracking-[-0.02em] sm:text-6xl">
            Know what fits before you move it.
          </h1>
          <p className="mt-5 text-lg text-muted">
            Enter your room’s real measurements, place your furniture, and see collisions, door
            swings, access space and walking routes in plan and in 3D.
          </p>
          <div className="mt-8">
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
          </div>
        </div>
        <figure className="surface p-6">
          <div className="aspect-[4/3]">
            <PlanThumbnail plan={EXAMPLE} label="Example plan of a bedroom with a bed, wardrobe, desk and nightstand" />
          </div>
          <figcaption className="mt-3 text-xs text-muted">
            An example 3.6 × 3.2 m bedroom. Every shape is drawn to its measured size.
          </figcaption>
        </figure>
      </main>
    </div>
  );
}

/** A sample room for the welcome page, drawn to scale. */
const EXAMPLE: ThumbnailPlan = {
  outline: [[0, 0], [3600, 0], [3600, 3200], [0, 3200]],
  items: [
    { kind: "bed", corners: [[300, 800], [2300, 800], [2300, 2200], [300, 2200]] },
    { kind: "storage", corners: [[300, 300], [750, 300], [750, 700], [300, 700]] },
    { kind: "wardrobe", corners: [[2900, 1200], [3500, 1200], [3500, 2400], [2900, 2400]] },
    { kind: "desk", corners: [[1800, 100], [3200, 100], [3200, 800], [1800, 800]] },
    { kind: "chair", corners: [[2300, 850], [2800, 850], [2800, 1350], [2300, 1350]] },
    { kind: "rug", corners: [[900, 2300], [2500, 2300], [2500, 3100], [900, 3100]] },
  ],
};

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
