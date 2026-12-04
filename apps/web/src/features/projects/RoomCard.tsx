"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import { ActionMenu, type MenuEntry } from "@/components/ActionMenu";
import { ArchiveIcon, ArrowRightIcon, CloseIcon, CopyIcon, MoreIcon, PencilIcon, PlanIcon, TrashIcon } from "@/components/icons";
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
  const router = useRouter();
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
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const status = STATUS[project.status];
  const href = `/studio/${project.id}`;

  const finish = async () => {
    const name = draft.trim();
    if (name && name !== project.name) await onRename(name);
    setEditing(false);
  };

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setMenuAt(null);
    if (restoreFocus) more.current?.focus();
  }, []);

  const entries: MenuEntry[] = owner
    ? [
        { label: "Open", icon: <ArrowRightIcon />, onSelect: () => router.push(href) },
        {
          label: "Rename", icon: <PencilIcon />, disabled: busy,
          onSelect: () => {
            setDraft(project.name);
            setEditing(true);
          },
        },
        { label: "Duplicate", icon: <CopyIcon />, disabled: busy, onSelect: onDuplicate },
        {
          label: project.home ? "Change its home" : "Put in a home", icon: <PlanIcon />, disabled: busy,
          onSelect: () => {
            setHomeDraft(project.home ?? "");
            setChoosingHome(true);
          },
        },
        {
          label: project.archived ? "Restore" : "Archive", icon: <ArchiveIcon />,
          disabled: busy, onSelect: onArchive,
        },
        "separator",
        { label: "Delete…", icon: <TrashIcon />, danger: true, disabled: busy, onSelect: onDelete },
      ]
    : [
        { label: "Open", icon: <ArrowRightIcon />, onSelect: () => router.push(href) },
        { label: "Make your own copy", icon: <CopyIcon />, disabled: busy, onSelect: onDuplicate },
        "separator",
        { label: "Leave this room…", icon: <CloseIcon />, danger: true, disabled: busy, onSelect: onLeave },
      ];

  return (
    <li className="group relative flex flex-col" data-testid="room-card" data-name={project.name}
      onContextMenu={(event) => {
        // Right-click anywhere on the card opens its actions where the pointer is.
        if (editing || choosingHome || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setMenuAt({ x: event.clientX, y: event.clientY });
      }}>
      <Link href={href} tabIndex={-1} aria-hidden="true"
        className="relative block aspect-[4/3] overflow-hidden rounded-lg bg-sheet p-5 shadow-[var(--shadow-raise)] transition-[box-shadow,translate] duration-200 ease-out group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-float)]">
        <PlanThumbnail plan={project.preview} label={`Plan of ${project.name}`} />
      </Link>
      <ActionMenu label={`Actions for ${project.name}`} entries={entries} at={menuAt} onClose={closeMenu} />

      <div className="flex flex-1 flex-col gap-1.5 px-1 pt-3.5">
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
          <div className="flex items-center gap-1">
            <h3 className="min-w-0 flex-1 truncate text-base font-semibold tracking-[-0.01em]">
              <Link href={href} className="rounded-xs hover:underline hover:underline-offset-4">
                {project.name}
              </Link>
            </h3>
            {/* Always shown, so the actions are found without knowing about right-click. */}
            <button ref={more} type="button" aria-label={`Actions for ${project.name}`} aria-haspopup="menu"
              aria-expanded={menuAt !== null} data-tip={menuAt ? undefined : "Actions"} data-tip-side="bottom"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setMenuAt(menuAt ? null : { x: box.right - 192, y: box.bottom + 6 });
              }}
              className="btn btn-quiet btn-icon -me-1.5 shrink-0 text-muted hover:text-ink aria-expanded:bg-wash aria-expanded:text-ink">
              <MoreIcon size={18} />
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
          <StatusBadge tone={status.tone}>{status.text}</StatusBadge>
          <span>
            {project.item_count} {project.item_count === 1 ? "item" : "items"}
            {project.unconfirmed_count > 0 && `, ${project.unconfirmed_count} unmeasured`}
          </span>
          {project.geometry_status !== "measured" && (
            <span className="rounded-full bg-caution-wash px-2 py-0.5 text-caution" data-testid="card-room-status">
              Room size: {STATUS_TEXT[project.geometry_status].label.toLowerCase()}
            </span>
          )}
        </div>
        <p className="text-xs text-muted">
          Edited {dateFormat.format(new Date(project.updated_at))}
          {!owner && (
            <span className="font-medium text-accent">
              {" "}· Shared with you, {project.role === "editor" ? "can edit" : "can view"}
            </span>
          )}
        </p>
        {choosingHome && (
          <div className="pt-1">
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
      </div>
    </li>
  );
}
