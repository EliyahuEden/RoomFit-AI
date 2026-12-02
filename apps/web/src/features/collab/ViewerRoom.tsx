"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ArrowLeftIcon } from "@/components/icons";
import { RoomSheet } from "@/features/sheet/RoomSheet";
import { api, messageOf, surfaceUrl } from "@/lib/api";
import type { ProjectDetail } from "@/lib/scene/types";
import { LIMITS } from "@/lib/scene/types";

import { CommentsPanel } from "./CommentsPanel";

const RoomView3D = dynamic(() => import("@/features/studio/RoomView3D"), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading the 3D view…</p>,
});

/**
 * Someone else's room you were invited to view: the plan, furniture and fit
 * check, the 3D view and comments. Changing it needs an editor invitation;
 * making your own copy doesn't.
 */
export function ViewerRoom({ project }: { project: ProjectDetail }) {
  const router = useRouter();
  const [show3d, setShow3d] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);

  const copy = async () => {
    setCopying(true);
    setProblem(null);
    try {
      const mine = await api.duplicateProject(project.id, `${project.name} copy`.slice(0, LIMITS.nameLength));
      router.push(`/studio/${mine.id}`);
    } catch (error) {
      setProblem(messageOf(error));
      setCopying(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-sheet">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-3 sm:px-8">
          <Link href="/" className="btn btn-quiet -ms-2"><ArrowLeftIcon /> Rooms</Link>
          <span className="rounded-full bg-wash px-2.5 py-0.5 text-xs font-medium text-muted" data-testid="viewer-badge">
            Shared with you · can view and comment
          </span>
          <div className="ms-auto flex flex-wrap gap-1.5">
            <button type="button" className="btn" aria-pressed={show3d} onClick={() => setShow3d((v) => !v)}>
              {show3d ? "Hide 3D" : "View in 3D"}
            </button>
            <button type="button" className="btn btn-primary" disabled={copying} onClick={() => void copy()}>
              {copying ? "Copying…" : "Make my own copy"}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          {problem && <p role="alert" className="text-sm text-conflict">{problem}</p>}
          {show3d && (
            <div className="surface relative aspect-[16/10] overflow-hidden">
              <RoomView3D scene={project.scene} selectedId={selected} conflictIds={new Set()}
                onSelect={setSelected} surfaceUrl={(id) => surfaceUrl(project.id, id)} />
            </div>
          )}
          <RoomSheet name={project.name} revision={project.revision} scene={project.scene}
            report={project.report} note="Shared with you. Ask the owner for an editor invitation to change it." />
        </div>
        <aside>
          <CommentsPanel projectId={project.id} isOwner={false} />
        </aside>
      </main>
    </div>
  );
}
