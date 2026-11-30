import { signInUrl } from "@/lib/api";

export function SignInPrompt({ returnTo, notice }: { returnTo: string; notice: string | null }) {
  return (
    <div className="max-w-md space-y-4">
      {notice && (
        <p role="alert" className="rounded-md bg-caution-wash p-3 text-sm text-caution">
          {notice}
        </p>
      )}
      <h2 className="font-display text-xl font-semibold">Sign in to plan your rooms</h2>
      <p className="text-sm text-muted">
        Your rooms are private to your account. You sign in with a separate sign-in service, so
        RoomFit never sees your password.
      </p>
      {/* A plain link: sign-in is a full page visit, not an in-app route. */}
      <a href={signInUrl(returnTo)} className="btn btn-primary">
        Sign in
      </a>
    </div>
  );
}
