"use client";

import Link from "next/link";
import { useState } from "react";

import { AppHeader } from "@/components/AppHeader";
import { api, messageOf } from "@/lib/api";

import { SignInPrompt } from "./SignInPrompt";
import { usePreferences } from "./usePreferences";
import { signOut, useSession } from "./useSession";

const PHRASE = "delete my account";

export function AccountPage() {
  const { state, retry } = useSession();

  return (
    <div className="min-h-dvh">
      <AppHeader email={state.status === "signed-in" ? state.email : undefined} />
      <main className="mx-auto max-w-2xl px-5 pt-12 pb-24 sm:px-8">
      <h1 className="display mb-10 text-[2.75rem] sm:text-5xl">Account</h1>

      {state.status === "loading" && <p className="text-muted">Loading…</p>}
      {state.status === "error" && (
        <div role="alert" className="rounded-xs bg-conflict-wash p-4 text-sm text-conflict">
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
        <div className="space-y-5">
          <section aria-labelledby="signed-in-as" className="float space-y-3 p-6 sm:p-7">
            <h2 id="signed-in-as" className="section-title">
              Signed in as
            </h2>
            <p>{state.email ?? "An account without an email address"}</p>
            <p className="text-xs text-muted">
              Account id <code className="select-all font-mono text-ink">{state.id}</code>
            </p>
            {state.isAdmin && (
              <p><Link href="/admin" className="text-sm underline underline-offset-4">Admin view</Link></p>
            )}
            <button type="button" className="btn" onClick={() => void signOut()}>
              Sign out
            </button>
          </section>
          <PreferencesForm />
          <section aria-labelledby="data-title" className="float space-y-3 p-6 sm:p-7">
            <h2 id="data-title" className="section-title">
              Your data
            </h2>
            <p className="text-sm text-muted">
              Every room with all its saved versions, suggestions, share links, assistant requests,
              saved furniture and preferences, as one JSON file. Photos are listed with their
              download addresses.{" "}
              <Link href="/privacy" className="text-ink underline underline-offset-4">What is kept, and why</Link>
            </p>
            <a href="/api/v1/account/export" download className="btn">
              Download a copy
            </a>
          </section>
          <DeleteAccount />
        </div>
      )}
      </main>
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
    <section aria-labelledby="delete-title" className="rounded-lg border border-conflict/25 bg-sheet p-6 sm:p-7">
      <h2 id="delete-title" className="text-lg font-semibold">
        Delete your account
      </h2>
      <p className="mt-2 text-sm text-muted">
        This permanently deletes your account, every room and every saved version, your photos
        and your saved furniture. It can’t be undone. Your login at the sign-in service is
        separate and stays there.{" "}
        <Link href="/privacy" className="text-ink underline underline-offset-4">How your data is handled</Link>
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

function PreferencesForm() {
  const { preferences, loaded, save } = usePreferences();
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const change = async (patch: Partial<typeof preferences>) => {
    setFailure(null);
    setSaved(false);
    try {
      await save({ ...preferences, ...patch });
      setSaved(true);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };

  return (
    <section aria-labelledby="preferences-title" className="float space-y-3 p-6 sm:p-7">
      <h2 id="preferences-title" className="section-title">
        Preferences
      </h2>
      <label className="block max-w-xs">
        <span className="label">New rooms start in</span>
        <select className="field" disabled={!loaded} value={preferences.default_unit}
          onChange={(event) => void change({ default_unit: event.target.value as typeof preferences.default_unit })}>
          <option value="cm">Centimetres</option>
          <option value="m">Metres</option>
          <option value="mm">Millimetres</option>
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 accent-(--color-accent)" disabled={!loaded}
          checked={preferences.reduce_motion}
          onChange={(event) => void change({ reduce_motion: event.target.checked })} />
        <span>
          Reduce motion
          <span className="block text-xs text-muted">
            Furniture and panels change instantly instead of gliding. Already on if your device
            asks for less motion.
          </span>
        </span>
      </label>
      <p className="min-h-5 text-xs" aria-live="polite">
        {failure ? <span className="text-conflict">{failure}</span> : saved ? <span className="text-valid">Saved.</span> : null}
      </p>
    </section>
  );
}

