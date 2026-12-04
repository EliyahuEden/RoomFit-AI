"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AppHeader } from "@/components/AppHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PlusIcon } from "@/components/icons";
import { useSession } from "@/features/account/useSession";
import { LandingPage } from "@/features/landing/LandingPage";
import { STATES } from "@/features/landing/SampleRoom";
import { api, messageOf, type ProjectCard } from "@/lib/api";
import { LIMITS } from "@/lib/scene/types";

import { BareRoom } from "./BareRoom";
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
            <p role="status" className="max-w-md rounded-sm bg-valid-wash p-3 text-sm text-valid">
              Your account and rooms were deleted.
            </p>
          )}
          {state.status === "loading" && <p className="text-band-muted">Loading…</p>}
          {state.status === "error" && (
            <div role="alert" className="max-w-md rounded-sm bg-conflict-wash p-4 text-sm text-conflict">
              <p>{state.message}</p>
              <button type="button" className="btn mt-3" onClick={retry}>
                Try again
              </button>
            </div>
          )}
          {state.status === "signed-out" && state.notice && (
            <p role="alert" className="max-w-md rounded-sm bg-caution-wash p-3 text-sm text-caution">{state.notice}</p>
          )}
        </>
      }
    />
  );
}

function Rooms() {
  const router = useRouter();
  const [archived, setArchived] = useState(false);
  const [projects, setProjects] = useState<ProjectCard[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ProjectCard | null>(null);

  useEffect(() => {
    let active = true;
    api.projects(archived).then(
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
  }, [attempt, archived]);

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

  // The landing page's sample bedroom, problems included, to try things on.
  const trySample = () =>
    act(async () => {
      const project = await api.createProject("Sample bedroom", STATES[0]!.scene);
      router.push(`/studio/${project.id}`);
    });

  return (
    <main className="mx-auto max-w-7xl px-5 pt-12 pb-24 sm:px-8">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="display text-[2.75rem] sm:text-5xl">
            {archived ? "Archived rooms" : "Your rooms"}
          </h1>
          {projects !== null && count > 0 && (
            <p className="mt-2 text-sm text-muted">
              {count} {count === 1 ? "room" : "rooms"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xs bg-wash p-0.5" role="group" aria-label="Show">
            {[false, true].map((value) => (
              <button key={String(value)} type="button" className="segment" aria-pressed={archived === value}
                onClick={() => {
                  setProjects(null);
                  setArchived(value);
                }}>
                {value ? "Archived" : "Current"}
              </button>
            ))}
          </div>
          {count > 0 && !archived && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void trySample()}>
                Try a sample room
              </button>
              <Link href="/new" className="btn btn-primary">
                <PlusIcon /> New room
              </Link>
            </>
          )}
        </div>
      </div>

      {failure && (
        <div role="alert" className="mb-6 rounded-sm bg-conflict-wash p-4 text-sm text-conflict">
          <p>{failure}</p>
          <button type="button" className="btn mt-3" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}

      {projects === null && !failure && (
        <ul aria-label="Loading rooms" className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2].map((n) => (
            <li key={n} aria-hidden>
              <div className="skeleton aspect-[4/3] rounded-lg" />
              <div className="skeleton mt-4 h-4 w-2/3 rounded-full" />
              <div className="skeleton mt-2.5 h-3 w-1/2 rounded-full" />
            </li>
          ))}
        </ul>
      )}

      {projects !== null && count === 0 && archived && (
        <p className="text-muted">
          No archived rooms. Archive a room to keep it out of the way without deleting it.
        </p>
      )}

      {projects !== null && count === 0 && !archived && (
        <section className="float grid items-center gap-x-10 gap-y-6 p-8 sm:p-12 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <div className="flex flex-col items-start gap-3">
          <h2 className="display text-3xl">Start with one room</h2>
          <p className="max-w-prose text-muted">
            You’ll need its width, depth and ceiling height. Then add your furniture, doors and
            windows, and RoomFit checks what fits.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/new" className="btn btn-primary">
              <PlusIcon /> Measure your first room
            </Link>
            <button type="button" className="btn" disabled={busy} onClick={() => void trySample()}>
              Try a sample room first
            </button>
          </div>
          <p className="text-xs text-muted">The sample is a made-up bedroom with a few problems to fix.</p>
          </div>
          <BareRoom className="order-first w-full max-w-80 justify-self-center md:order-none" />
        </section>
      )}

      {projects !== null && count > 0 && groupByHome(projects).map(([homeName, rooms]) => (
        <section key={homeName ?? ""} className="mb-14" aria-label={homeName ?? "Rooms on their own"}>
          {homeName !== null && (
            <h2 className="mb-4 text-lg font-semibold tracking-[-0.01em]">{homeName}
              <span className="ms-2 text-sm font-normal text-muted">{rooms.length} {rooms.length === 1 ? "room" : "rooms"}</span>
            </h2>
          )}
        <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rooms.map((project) => (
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
              onArchive={() => void act(() => api.archiveProject(project.id, !project.archived))}
              onDelete={() => setDeleting(project)}
              onLeave={() => {
                if (window.confirm(`Leave ${project.name}? You'll need a new invitation to come back.`)) {
                  void act(() => api.leaveRoom(project.id));
                }
              }}
              homes={homeNames(projects)}
              onHome={(name) => act(() => api.setHome(project.id, name))}
            />
          ))}
        </ul>
        </section>
      ))}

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

const homeNames = (projects: ProjectCard[]) =>
  [...new Set(projects.flatMap((p) => (p.home ? [p.home] : [])))].sort((a, b) => a.localeCompare(b));

/** Rooms grouped by home, homes in name order, rooms on their own last. */
export function groupByHome(projects: ProjectCard[]): [string | null, ProjectCard[]][] {
  const groups = homeNames(projects).map((name): [string | null, ProjectCard[]] =>
    [name, projects.filter((p) => p.home === name)]);
  const alone = projects.filter((p) => !p.home);
  return alone.length ? [...groups, [null, alone]] : groups;
}

