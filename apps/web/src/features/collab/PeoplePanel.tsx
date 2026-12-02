"use client";

import { useEffect, useState } from "react";

import { CopyIcon, TrashIcon } from "@/components/icons";
import { api, messageOf, type Invite, type Member, type MemberRole } from "@/lib/api";

const ROLE_TEXT: Record<MemberRole, string> = {
  editor: "Can edit",
  viewer: "Can view and comment",
};

/** The owner invites people with a single-use link and manages who is in the room. */
export function PeoplePanel({ projectId }: { projectId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState<MemberRole>("editor");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([api.members(projectId), api.invites(projectId)]).then(
      ([foundMembers, foundInvites]) => {
        if (!active) return;
        setMembers(foundMembers);
        setInvites(foundInvites);
      },
      (error) => {
        if (active) setProblem(messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [projectId, refresh]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      setRefresh((n) => n + 1);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="people-title" className="space-y-3">
      <h2 id="people-title" className="section-title">People</h2>
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <select className="field" aria-label="Invite as" value={role}
          onChange={(event) => setRole(event.target.value as MemberRole)}>
          <option value="editor">{ROLE_TEXT.editor}</option>
          <option value="viewer">{ROLE_TEXT.viewer}</option>
        </select>
        <button type="button" className="btn" disabled={busy}
          onClick={() => void act(async () => {
            const created = await api.createInvite(projectId, role);
            setLink(`${window.location.origin}/invite/${created.token}`);
            setCopied(false);
          })}>
          Make invitation
        </button>
      </div>
      {link && (
        <div className="space-y-1" data-testid="new-invite-link">
          <div className="flex gap-1.5">
            <input className="field text-xs" readOnly value={link} aria-label="Invitation link"
              onFocus={(event) => event.target.select()} />
            <button type="button" className="btn px-2" onClick={() => {
              void navigator.clipboard?.writeText(link).then(() => setCopied(true));
            }}>
              <CopyIcon size={14} label="Copy invitation link" />
            </button>
          </div>
          <p className="text-xs text-muted">
            {copied ? "Copied. " : ""}Works once, for 7 days. Whoever opens it signs in, then joins. It
            is shown only now.
          </p>
        </div>
      )}

      {members.length > 0 && (
        <ul className="space-y-1.5" data-testid="member-list">
          {members.map((member) => (
            <li key={member.user_id} className="grid grid-cols-[1fr_auto_auto] items-center gap-1.5 text-sm">
              <span className="truncate">{member.email ?? "Someone without an email"}</span>
              <select className="field min-h-8 py-0 text-xs" aria-label={`Role of ${member.email ?? "member"}`}
                value={member.role} disabled={busy}
                onChange={(event) => void act(() => api.setMemberRole(projectId, member.user_id, event.target.value as MemberRole))}>
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
              <button type="button" className="btn min-h-8 px-2" disabled={busy}
                onClick={() => void act(() => api.removeMember(projectId, member.user_id))}>
                <TrashIcon size={13} label={`Remove ${member.email ?? "member"}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {invites.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted">Unused invitations</p>
          <ul className="space-y-1">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-2 text-xs">
                <span>{ROLE_TEXT[invite.role]}, until {new Date(invite.expires_at).toLocaleDateString()}</span>
                <button type="button" className="underline underline-offset-2" disabled={busy}
                  onClick={() => void act(() => api.revokeInvite(projectId, invite.id))}>
                  Withdraw
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {problem && <p role="alert" className="text-xs text-conflict">{problem}</p>}
    </section>
  );
}
