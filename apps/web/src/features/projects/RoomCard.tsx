"use client";

import Link from "next/link";
import { useState } from "react";

import { ArchiveIcon, CopyIcon, PencilIcon, PlanIcon, TrashIcon } from "@/components/icons";
import { StatusBadge, type Tone } from "@/components/StatusBadge";
import type { ProjectCard } from "@/lib/api";
import { LIMITS } from "@/lib/scene/types";

import { PlanThumbnail } from "./PlanThumbnail";
import { STATUS_TEXT } from "@/lib/scene/calibrate";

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
  onArchive: () => void;
  onDelete: () => void;
  onLeave: () => void;
  onHome: (home: string | null) => Promise<void>;
  /** Existing homes, offered when choosing one. */
  homes: string[];
};

export function RoomCard({
  project, busy, onRename, onDuplicate, onArchive, onDelete, onLeave, onHome, homes,
}: Props) {
  const owner = project.role === "owner";
  const [choosingHome, setChoosingHome] = useState(false);
  const [homeDraft, setHomeDraft] = useState(project.home ?? "");
  const homeList = `homes-${project.id}`;
  const finishHome = async () => {
    const home = homeDraft.trim() || null;
    if (home !== project.home) await onHome(home);
    setChoosingHome(false);
  };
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
          {project.geometry_status !== "measured" && (
            <span className="rounded-full bg-caution-wash px-2 py-0.5 text-caution" data-testid="card-room-status">
              Room size: {STATUS_TEXT[project.geometry_status].label.toLowerCase()}
            </span>
          )}
        </div>
        <p className="text-xs text-muted">Edited {dateFormat.format(new Date(project.updated_at))}</p>
        {choosingHome && (
          <div>
            <input className="field" aria-label={`Home for ${project.name}`} list={homeList} autoFocus
              placeholder="e.g. New flat" maxLength={80} value={homeDraft}
              onChange={(event) => setHomeDraft(event.target.value)}
              onBlur={() => void finishHome()}
              onKeyDown={(event) => {
                if (event.key === "Enter") void finishHome();
                if (event.key === "Escape") setChoosingHome(false);
              }} />
            <datalist id={homeList}>
              {homes.map((home) => <option key={home} value={home} />)}
            </datalist>
            <p className="mt-1 text-xs text-muted">Leave empty to take it out of its home.</p>
          </div>
        )}
        {!owner && (
          <p className="text-xs font-medium text-accent">
            Shared with you · {project.role === "editor" ? "can edit" : "can view"}
          </p>
        )}
        <div className="mt-auto flex gap-1 pt-1">
          {owner ? (<>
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
          <button type="button" className="btn btn-quiet btn-icon" disabled={busy}
            aria-label={`Put ${project.name} in a home`} title="Group into a home"
            onClick={() => {
              setHomeDraft(project.home ?? "");
              setChoosingHome(true);
            }}>
            <PlanIcon />
          </button>
          <button type="button" className="btn btn-quiet btn-icon" disabled={busy}
            aria-label={`${project.archived ? "Restore" : "Archive"} ${project.name}`}
            title={project.archived ? "Move back to your rooms" : "Archive"} onClick={onArchive}>
            <ArchiveIcon />
          </button>
          <button type="button" className="btn btn-quiet btn-icon ms-auto hover:!text-conflict"
            disabled={busy} aria-label={`Delete ${project.name}`} title="Delete" onClick={onDelete}>
            <TrashIcon />
          </button>
          </>) : (<>
          <button type="button" className="btn btn-quiet btn-icon" disabled={busy}
            aria-label={`Duplicate ${project.name}`} title="Make your own copy" onClick={onDuplicate}>
            <CopyIcon />
          </button>
          <button type="button" className="btn btn-quiet ms-auto text-xs" disabled={busy} onClick={onLeave}>
            Leave
          </button>
          </>)}
        </div>
      </div>
    </li>
  );
}
