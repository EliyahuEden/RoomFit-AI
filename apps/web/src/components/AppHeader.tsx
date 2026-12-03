"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ApplyPreferences } from "@/features/account/usePreferences";
import { signOut } from "@/features/account/useSession";

/**
 * The product mark: a square room laid with four 1:2 modules turning around a
 * square one, the oldest way of planning a floor by modules. Drawn for the
 * charcoal band; `onPaper` draws it in ink for light grounds.
 */
export function Wordmark({ onPaper = false }: { onPaper?: boolean }) {
  const edge = onPaper ? "var(--color-ink)" : "var(--color-band-text)";
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 display text-[15px] tracking-[-0.01em] [font-variation-settings:'wdth'_125]">
      <svg viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
        <g stroke={edge} strokeWidth={1.4} strokeLinejoin="miter">
          <rect x="2" y="2" width="13.33" height="6.67" fill="var(--color-straw)" />
          <rect x="15.33" y="2" width="6.67" height="13.33" fill="var(--color-straw)" />
          <rect x="8.67" y="15.33" width="13.33" height="6.67" fill="var(--color-straw)" />
          <rect x="2" y="8.67" width="6.67" height="13.33" fill="var(--color-straw)" />
          <rect x="8.67" y="8.67" width="6.66" height="6.66" fill="var(--color-wood)" />
        </g>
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
    <header className="band">
      {email !== undefined && <ApplyPreferences />}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 sm:px-8">
        <Wordmark />
        <nav aria-label="Main" className="flex items-center gap-1 text-sm">
          {LINKS.map((link) => {
            const current = link.href === "/" ? path === "/" : path.startsWith(link.href);
            return (
              <Link key={link.href} href={link.href}
                aria-current={current ? "page" : undefined}
                className="rounded-xs px-2.5 py-1.5 text-band-muted transition-colors duration-150 hover:text-band-text aria-[current=page]:bg-band-text/12 aria-[current=page]:text-band-text">
                {link.label}
              </Link>
            );
          })}
        </nav>
        {email !== undefined && (
          <nav aria-label="Account" className="ms-auto flex items-center gap-3 text-sm">
            <span className="hidden text-band-muted sm:inline">{email}</span>
            <button type="button" className="btn btn-band" onClick={() => void signOut()}>
              Sign out
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
