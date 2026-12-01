"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ArrowLeftIcon } from "@/components/icons";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { api, ApiError, isSignedOut, messageOf } from "@/lib/api";
import type { ProjectDetail } from "@/lib/scene/types";

import { RoomSheet } from "./RoomSheet";

/** The saved version of a room, laid out for paper. */
export function PrintPage({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    let active = true;
    api.project(projectId).then(
      (result) => active && setProject(result),
      (error) => {
        if (!active) return;
        if (isSignedOut(error)) return setSignedOut(true);
        const missing = error instanceof ApiError && [404, 422].includes(error.status);
        setFailure(missing ? "That room does not exist." : messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId]);

  if (signedOut) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-6">
        <SignInPrompt returnTo={`/studio/${projectId}/print`} notice={null} />
      </div>
    );
  }

  const printed = new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="min-h-dvh">
      <header className="no-print border-b border-line bg-sheet">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-3 sm:px-8">
          <Link href={`/studio/${encodeURIComponent(projectId)}`} className="btn btn-quiet -ms-2">
            <ArrowLeftIcon /> Back to the room
          </Link>
          <p className="text-xs text-muted">The saved version. Unsaved changes are not included.</p>
          <button type="button" className="btn btn-primary ms-auto" disabled={!project}
            onClick={() => window.print()}>
            Print
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8 print:max-w-none print:p-0">
        {failure && <p role="alert" className="text-conflict">{failure}</p>}
        {!project && !failure && <p className="text-muted">Loading the room…</p>}
        {project && (
          <RoomSheet name={project.name} revision={project.revision} scene={project.scene}
            report={project.report} note={`printed ${printed}`} />
        )}
      </main>
    </div>
  );
}
