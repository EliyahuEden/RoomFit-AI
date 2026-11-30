"use client";

import Link from "next/link";
import { useState } from "react";

import { api, messageOf } from "@/lib/api";

import { SignInPrompt } from "./SignInPrompt";
import { signOut, useSession } from "./useSession";

const PHRASE = "delete my account";

export function AccountPage() {
  const { state, retry } = useSession();

  return (
    <div className="mx-auto max-w-2xl px-5 py-8 sm:px-8 sm:py-12">
      <Link href="/" className="btn mb-8">
        ← Your rooms
      </Link>
      <h1 className="font-display mb-8 text-3xl font-semibold tracking-tight">Account</h1>

      {state.status === "loading" && <p className="text-muted">Loading…</p>}
      {state.status === "error" && (
        <div role="alert" className="rounded-md bg-conflict-wash p-4 text-sm text-conflict">
          <p>{state.message}</p>
          <button type="button" className="btn mt-3" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {state.status === "signed-out" && (
        <SignInPrompt returnTo="/account" notice={state.notice} />
      )}
      {state.status === "signed-in" && (
        <div className="space-y-10">
          <section aria-labelledby="signed-in-as" className="space-y-3">
            <h2 id="signed-in-as" className="eyebrow">
              Signed in as
            </h2>
            <p>{state.email ?? "An account without an email address"}</p>
            <button type="button" className="btn" onClick={() => void signOut()}>
              Sign out
            </button>
          </section>
          <DeleteAccount />
        </div>
      )}
    </div>
  );
}

function DeleteAccount() {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (typed !== PHRASE) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.deleteAccount();
      // A full reload on purpose: nothing from the deleted account stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/?account=deleted");
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="delete-title" className="rounded-lg border border-conflict p-5">
      <h2 id="delete-title" className="font-display text-lg font-semibold">
        Delete your account
      </h2>
      <p className="mt-2 text-sm text-muted">
        This permanently deletes your account, every room and every saved version. It can’t be
        undone. Your login at the sign-in service is separate and stays there.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="block">
          <span className="label">Type “{PHRASE}” to confirm</span>
          <input
            className="field"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        {failure && (
          <p role="alert" className="text-sm text-conflict">
            {failure}
          </p>
        )}
        <button type="submit" className="btn !text-conflict" disabled={typed !== PHRASE || busy}>
          {busy ? "Deleting…" : "Delete account permanently"}
        </button>
      </form>
    </section>
  );
}
