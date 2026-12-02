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
import { api, messageOf, signInUrl, type ProjectCard } from "@/lib/api";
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
            <p role="status" className="mb-6 rounded-sm bg-valid-wash p-3 text-sm text-valid">
              Your account and rooms were deleted.
            </p>
          )}
          {state.status === "loading" && <p className="text-muted">Loading…</p>}
          {state.status === "error" && (
            <div role="alert" className="rounded-sm bg-conflict-wash p-4 text-sm text-conflict">
              <p>{state.message}</p>
              <button type="button" className="btn mt-3" onClick={retry}>
                Try again
              </button>
            </div>
          )}
          {state.status === "signed-out" && <StartRoom notice={state.notice} />}
        </>
      }
    />
  );
}

/** The landing's one action: start a room. Signing in comes first, in the same click. */
function StartRoom({ notice }: { notice: string | null }) {
  return (
    <div className="space-y-4">
      {notice && (
        <p role="alert" className="max-w-md rounded-sm bg-caution-wash p-3 text-sm text-caution">{notice}</p>
      )}
      <a href={signInUrl("/new")} className="btn btn-primary min-h-13 px-7 text-lg">Plan your room</a>
      <p className="max-w-sm text-sm text-muted">
        You sign in first. Your rooms are private to your account, and RoomFit never sees your password.
      </p>
    </div>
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
    <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-4xl">
            {archived ? "Archived rooms" : "Your rooms"}
          </h1>
          {projects !== null && count > 0 && (
            <p className="mt-1 text-sm text-muted">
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
        <ul aria-label="Loading rooms" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((n) => (
            <li key={n} className="surface aspect-[4/3] animate-pulse bg-wash" />
          ))}
        </ul>
      )}

      {projects !== null && count === 0 && archived && (
        <p className="text-muted">
          No archived rooms. Archive a room to keep it out of the way without deleting it.
        </p>
      )}

      {projects !== null && count === 0 && !archived && (
        <section className="surface flex flex-col items-start gap-3 p-8 sm:p-10">
          <h2 className="text-xl font-semibold">Start with one room</h2>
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
        </section>
      )}

      {projects !== null && count > 0 && groupByHome(projects).map(([homeName, rooms]) => (
        <section key={homeName ?? ""} className="mb-10" aria-label={homeName ?? "Rooms on their own"}>
          {homeName !== null && (
            <h2 className="mb-3 text-lg font-semibold">{homeName}
              <span className="ms-2 text-sm font-normal text-muted">{rooms.length} {rooms.length === 1 ? "room" : "rooms"}</span>
            </h2>
          )}
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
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

