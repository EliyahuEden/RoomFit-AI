"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ApplyPreferences } from "@/features/account/usePreferences";
import { signOut } from "@/features/account/useSession";

/** The product mark: a room outline with an L-shaped cut, drawn on the 20 px grid. */
export function Wordmark() {
  return (
    <Link href="/" className="inline-flex items-center gap-2 font-semibold tracking-[-0.01em]">
      <svg viewBox="0 0 20 20" width={22} height={22} aria-hidden="true">
        <path d="M3 3h9v5h5v9H3z" fill="var(--color-wood-wash)" stroke="var(--color-ink)"
          strokeWidth={1.6} strokeLinejoin="round" />
        <rect x="5.5" y="10.5" width="5" height="4" fill="var(--color-olive)" />
      </svg>
      RoomFit
    </Link>
  );
}

const LINKS = [
  { href: "/", label: "Rooms" },
  { href: "/account", label: "Account" },
];

export function AppHeader({ email }: { email?: string | null }) {
  const path = usePathname();
  return (
    <header className="border-b border-line bg-sheet">
      {email !== undefined && <ApplyPreferences />}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 sm:px-8">
        <Wordmark />
        <nav aria-label="Main" className="flex items-center gap-1 text-sm">
          {LINKS.map((link) => {
            const current = link.href === "/" ? path === "/" : path.startsWith(link.href);
            return (
              <Link key={link.href} href={link.href}
                aria-current={current ? "page" : undefined}
                className="rounded-md px-2.5 py-1.5 text-muted transition-colors duration-150 hover:text-ink aria-[current=page]:bg-wash aria-[current=page]:text-ink">
                {link.label}
              </Link>
            );
          })}
        </nav>
        {email !== undefined && (
          <nav aria-label="Account" className="ms-auto flex items-center gap-3 text-sm">
            <span className="hidden text-muted sm:inline">{email}</span>
            <button type="button" className="btn btn-quiet" onClick={() => void signOut()}>
              Sign out
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
