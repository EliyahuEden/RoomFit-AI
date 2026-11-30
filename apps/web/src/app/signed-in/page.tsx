import Link from "next/link";

/** Where the "sign in in a new tab" flow ends, so an open room is left untouched. */
export default function Page() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">You’re signed in again</h1>
      <p className="text-muted">
        Close this tab, go back to your room and save. Your unsaved changes are still there.
      </p>
      <Link href="/" className="btn">
        Your rooms
      </Link>
    </div>
  );
}
