"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { SignInPrompt } from "@/features/account/SignInPrompt";
import { api, ApiError, isSignedOut, messageOf } from "@/lib/api";
import type { ProjectDetail } from "@/lib/scene/types";

import { ViewerRoom } from "@/features/collab/ViewerRoom";

import { Studio } from "./Studio";

export function StudioLoader({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.project(projectId).then(
      (result) => {
        if (!active) return;
        setProject(result);
        setFailure(null);
      },
      (error) => {
        if (!active) return;
        if (isSignedOut(error)) {
          setSignedOut(true);
          return;
        }
        const missing = error instanceof ApiError && [404, 422].includes(error.status);
        setFailure(missing ? "That room does not exist." : messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, attempt]);

  // Someone else's room you may only view opens read-only, with comments.
  if (project?.role === "viewer") return <ViewerRoom project={project} />;

  if (project) {
    return (
      <Studio key={`${project.id}:${attempt}`} project={project}
        onReload={() => {
          setProject(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  if (signedOut) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-6">
        <SignInPrompt returnTo={`/studio/${projectId}`} notice={null} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      {failure ? (
        <>
          <p role="alert">{failure}</p>
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
            <Link href="/" className="btn">
              Your rooms
            </Link>
          </div>
        </>
      ) : (
        <p className="text-muted">Opening your room…</p>
      )}
    </div>
  );
}
