"use client";

import Link from "next/link";
import { useState } from "react";

import { CopyIcon, PencilIcon, TrashIcon } from "@/components/icons";
import { StatusBadge, type Tone } from "@/components/StatusBadge";
import type { ProjectCard } from "@/lib/api";
import { LIMITS } from "@/lib/scene/types";

import { PlanThumbnail } from "./PlanThumbnail";

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

const STATUS: Record<ProjectCard["status"], { tone: Tone; text: string }> = {
  invalid: { tone: "conflict", text: "Has conflicts" },
  partially_verified: { tone: "caution", text: "Partly checked" },
  valid: { tone: "ok", text: "Passes all checks" },
  unknown: { tone: "caution", text: "Fit unknown" },
};

type Props = {
  project: ProjectCard;
  busy: boolean;
  onRename: (name: string) => Promise<void>;
  onDuplicate: () => void;
  onDelete: () => void;
};

export function RoomCard({ project, busy, onRename, onDuplicate, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.name);
  const status = STATUS[project.status];
  const href = `/studio/${project.id}`;

  const finish = async () => {
    const name = draft.trim();
    if (name && name !== project.name) await onRename(name);
    setEditing(false);
  };

  return (
    <li className="surface group flex flex-col overflow-hidden transition-shadow duration-200 hover:shadow-float"
      data-testid="room-card" data-name={project.name}>
      <Link href={href} tabIndex={-1} aria-hidden="true"
        className="block aspect-[4/3] bg-paper p-4">
        <PlanThumbnail plan={project.preview} label={`Plan of ${project.name}`} />
      </Link>
      <div className="flex flex-1 flex-col gap-2 border-t border-line p-4">
        {editing ? (
          <input
            className="field"
            aria-label="Room name"
            autoFocus
            maxLength={LIMITS.nameLength}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void finish()}
            onKeyDown={(event) => {
              if (event.key === "Enter") void finish();
              if (event.key === "Escape") {
                setDraft(project.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <h3 className="min-w-0 truncate text-base font-semibold">
            <Link href={href} className="hover:underline">
              {project.name}
            </Link>
          </h3>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <StatusBadge tone={status.tone}>{status.text}</StatusBadge>
          <span>
            {project.item_count} {project.item_count === 1 ? "item" : "items"}
            {project.unconfirmed_count > 0 && ` · ${project.unconfirmed_count} unmeasured`}
          </span>
        </div>
        <p className="text-xs text-muted">Edited {dateFormat.format(new Date(project.updated_at))}</p>
        <div className="mt-auto flex gap-1 pt-1">
          <button type="button" className="btn btn-quiet btn-icon" disabled={busy}
            aria-label={`Rename ${project.name}`} title="Rename"
            onClick={() => {
              setDraft(project.name);
              setEditing(true);
            }}>
            <PencilIcon />
          </button>
          <button type="button" className="btn btn-quiet btn-icon" disabled={busy}
            aria-label={`Duplicate ${project.name}`} title="Duplicate" onClick={onDuplicate}>
            <CopyIcon />
          </button>
          <button type="button" className="btn btn-quiet btn-icon ms-auto hover:!text-conflict"
            disabled={busy} aria-label={`Delete ${project.name}`} title="Delete" onClick={onDelete}>
            <TrashIcon />
          </button>
        </div>
      </div>
    </li>
  );
}
