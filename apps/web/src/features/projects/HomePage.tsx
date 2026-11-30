"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api, messageOf } from "@/lib/api";
import type { ProjectSummary } from "@/lib/scene/types";

import { RoomForm } from "./RoomForm";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function HomePage() {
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
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <header className="mb-10 border-b border-line pb-8">
        <p className="eyebrow mb-3">RoomFit AI · local development build</p>
        <h1 className="font-display max-w-2xl text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl">
          Know what fits before you move it.
        </h1>
        <p className="mt-4 max-w-xl text-muted">
          Enter your room’s real measurements, place your furniture, and see collisions in plan and
          in 3D. Door swings and walking space are not checked yet.
        </p>
      </header>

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
    </div>
  );
}
