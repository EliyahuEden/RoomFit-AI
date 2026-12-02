"use client";

import { useEffect, useState } from "react";

import { api, isSignedOut, messageOf } from "@/lib/api";

export type SessionState =
  | { status: "loading" }
  | { status: "signed-in"; email: string | null; id: string; isAdmin: boolean }
  | { status: "signed-out"; notice: string | null }
  | { status: "error"; message: string };

const NOTICES: Record<string, string> = {
  failed: "Sign-in didn’t complete. Try again.",
  unavailable: "The sign-in service can’t be reached right now. Try again shortly.",
};

/** Asks the server who is signed in. The server, not the browser, is the authority. */
export function useSession() {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.me().then(
      (me) =>
        active && setState({ status: "signed-in", email: me.email, id: me.id, isAdmin: me.is_admin }),
      (error) => {
        if (!active) return;
        if (!isSignedOut(error)) {
          setState({ status: "error", message: messageOf(error) });
          return;
        }
        const outcome = new URLSearchParams(window.location.search).get("signin") ?? "";
        setState({ status: "signed-out", notice: NOTICES[outcome] ?? null });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  return { state, retry: () => setAttempt((n) => n + 1) };
}

/** Sign out here, and at the provider too if it supports that. */
export async function signOut() {
  const { provider_logout_url } = await api.signOut();
  window.location.assign(provider_logout_url ?? "/");
}
