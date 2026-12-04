"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { CopyIcon, ShareIcon } from "@/components/icons";
import { PeoplePanel } from "@/features/collab/PeoplePanel";
import { api, messageOf, type ShareLink } from "@/lib/api";

const EXPIRY = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

type Props = {
  projectId: string;
  /** The saved version. Unsaved changes are never shared. */
  revision: number;
  dirty: boolean;
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Share and print, from the studio header. A disclosure panel, not a modal. */
export function SharePanel({ projectId, revision, dirty }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent | MouseEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    window.addEventListener("mousedown", close);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("mousedown", close);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button type="button" className="btn max-sm:min-w-9 max-sm:px-0" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}>
        <ShareIcon size={16} /> <span className="max-sm:sr-only">Share</span>
      </button>
      {open && (
        <div id={panelId} role="region" aria-label="Share this room"
          className="float-high absolute end-0 top-full z-30 mt-1.5 max-h-[calc(100dvh-6rem)] w-[min(22rem,calc(100vw-2rem))] animate-rise space-y-5 overflow-y-auto p-4">
          <ShareBody projectId={projectId} revision={revision} dirty={dirty} />
          <div className="border-t border-line pt-4">
            <PeoplePanel projectId={projectId} />
          </div>
        </div>
      )}
    </div>
  );
}

function ShareBody({ projectId, revision, dirty }: Props) {
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [created, setCreated] = useState<{ url: string; revision: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(() => {
    api.shareLinks(projectId).then(setLinks, (error) => setFailure(messageOf(error)));
  }, [projectId]);
  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    setFailure(null);
    setCopied(false);
    try {
      const link = await api.createShareLink(projectId, revision, days);
      setCreated({ url: `${window.location.origin}/shared/${link.token}`, revision: link.revision });
      load();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setFailure(null);
    try {
      await api.revokeShareLink(projectId, id);
      load();
    } catch (error) {
      setFailure(messageOf(error));
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setFailure("Couldn’t copy. Select the link and copy it yourself.");
    }
  };

  return (
    <div className="space-y-3 text-sm">
      <h2 className="section-title">Share a read-only link</h2>
      <p className="text-xs text-muted">
        Anyone with the link can see version {revision}: the room’s name, measurements, furniture
        and fit check. They can’t change anything, and later saves don’t change what they see.
      </p>
      {dirty && (
        <p className="rounded-xs bg-caution-wash p-2 text-xs text-caution">
          You have unsaved changes. The link shows the saved version, without them.
        </p>
      )}
      <div className="flex items-end gap-2">
        <label className="block grow">
          <span className="label">Link works for</span>
          <select className="field" value={days}
            onChange={(event) => setDays(Number(event.target.value) as 1 | 7 | 30)}>
            {EXPIRY.map((option) => (
              <option key={option.days} value={option.days}>{option.label}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={create}>
          {busy ? "Making link…" : "Make link"}
        </button>
      </div>

      {created && (
        <div className="space-y-1.5 rounded-xs bg-wash p-2.5" data-testid="new-share-link">
          <label className="block">
            <span className="label">Link to version {created.revision}</span>
            <input className="field font-mono text-xs" readOnly value={created.url}
              onFocus={(event) => event.target.select()} />
          </label>
          <div className="flex items-center gap-2">
            <button type="button" className="btn" onClick={() => copy(created.url)}>
              <CopyIcon size={14} /> {copied ? "Copied" : "Copy link"}
            </button>
            <span className="text-xs text-muted">Copy it now: it can’t be shown again.</span>
          </div>
        </div>
      )}

      {failure && <p role="alert" className="text-xs text-conflict">{failure}</p>}

      <div>
        <h3 className="label">Working links</h3>
        {links === null ? (
          <p className="text-xs text-muted">Loading…</p>
        ) : links.length === 0 ? (
          <p className="text-xs text-muted">None.</p>
        ) : (
          <ul className="space-y-1" data-testid="share-links">
            {links.map((link) => (
              <li key={link.id} className="flex items-center justify-between gap-2 text-xs">
                <span>
                  Version {link.revision}, works until {formatDate(link.expires_at)}
                </span>
                <button type="button" className="btn btn-quiet min-h-7 !px-2 text-xs !text-conflict"
                  onClick={() => revoke(link.id)}>
                  Turn off
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-line pt-3">
        <a className="btn w-full" href={`/studio/${encodeURIComponent(projectId)}/print`}>
          Printable plan of version {revision}
        </a>
      </div>
    </div>
  );
}
