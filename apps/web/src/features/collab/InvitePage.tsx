"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Wordmark } from "@/components/AppHeader";
import { SignInPrompt } from "@/features/account/SignInPrompt";
import { useSession } from "@/features/account/useSession";
import { api, ApiError, messageOf, type InviteInfo } from "@/lib/api";

const ROLE_TEXT = { editor: "view and change", viewer: "view and comment on" } as const;

/** Opening an invitation: sign in if needed, see whose room it is, then join. */
export function InvitePage({ token }: { token: string }) {
  const router = useRouter();
  const { state } = useSession();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const signedIn = state.status === "signed-in";

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    api.invite(token).then(
      (found) => {
        if (active) setInfo(found);
      },
      (error) => {
        if (!active) return;
        setFailure(error instanceof ApiError && [404, 422].includes(error.status)
          ? "This invitation has been used, has expired or was withdrawn. Ask for a new one."
          : messageOf(error));
      },
    );
    return () => {
      active = false;
    };
  }, [token, signedIn]);

  const join = async () => {
    setJoining(true);
    setFailure(null);
    try {
      const { project_id } = await api.acceptInvite(token);
      router.replace(`/studio/${project_id}`);
    } catch (error) {
      setFailure(messageOf(error));
      setJoining(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <Wordmark onPaper />
      {state.status === "signed-out" && (
        <SignInPrompt returnTo={`/invite/${token}`} notice={state.notice} />
      )}
      {state.status === "loading" && <p className="text-muted">Loading…</p>}
      {failure && (
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">Invitation not working</h1>
          <p className="text-muted">{failure}</p>
        </div>
      )}
      {info && !failure && (
        <div className="surface space-y-4 p-6">
          <h1 className="text-xl font-semibold">Join “{info.room_name}”</h1>
          <p className="text-muted">
            {info.invited_by ?? "The owner"} invited you to {ROLE_TEXT[info.role]} this room. It stays
            theirs; you can leave at any time.
          </p>
          <button type="button" className="btn btn-primary w-full" disabled={joining} onClick={() => void join()}>
            {joining ? "Joining…" : "Join the room"}
          </button>
        </div>
      )}
    </div>
  );
}
