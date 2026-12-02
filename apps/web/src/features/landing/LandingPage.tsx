import type { ReactNode } from "react";

import { Wordmark } from "@/components/AppHeader";
import { CheckIcon, ConflictIcon } from "@/components/icons";
import { FurnitureThumbnail } from "@/features/catalog/FurnitureThumbnail";
import { CHECK_LABELS } from "@/features/studio/status";
import type { Finish } from "@/lib/catalog";
import type { ItemKind } from "@/lib/scene/types";
import { signInUrl } from "@/lib/api";

import { SampleRoom, STATES } from "./SampleRoom";

type Props = {
  /** Sign-in state and notices, rendered where the call to action is. */
  status: ReactNode;
  signedOut: boolean;
};

const STARTER: { kind: ItemKind; shape: string; size: [number, number, number]; finish: Finish }[] = [
  { kind: "bed", shape: "bed-panel", size: [1450, 2050, 1000],
    finish: { id: "oak", name: "Light oak", material: "wood", color: "#c9a57d" } },
  { kind: "sofa", shape: "sofa-rounded", size: [1800, 950, 850],
    finish: { id: "olive", name: "Olive wool", material: "fabric", color: "#8d977c" } },
  { kind: "desk", shape: "desk-pedestal", size: [1300, 650, 750],
    finish: { id: "walnut", name: "Walnut", material: "wood", color: "#7b553a" } },
  { kind: "storage", shape: "bookcase", size: [900, 300, 1800],
    finish: { id: "white", name: "Warm white", material: "paint", color: "#eeebe3" } },
];

const CHECKED = (Object.keys(CHECK_LABELS) as (keyof typeof CHECK_LABELS)[]).filter(
  (check) => check !== "windows_and_fixed_obstacles",
);
const NOT_CHECKED = [
  "Getting it through the front door and up the stairs",
  "Room to assemble flat-pack furniture",
  "Power outlets, radiators you haven’t entered, skirting boards",
  "Wall condition and what a wall can hold",
  "Building rules and safety regulations",
];

/**
 * The welcome page for visitors who are not signed in. Built on a lattice:
 * panes joined by pale wood frame lines, charcoal bands at the joints.
 */
export function LandingPage({ status, signedOut }: Props) {
  const problem = STATES[0]!;
  return (
    <div className="min-h-dvh">
      <header className="band">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Wordmark />
          <nav className="flex items-center gap-5" aria-label="Welcome">
            <a href="#checks" className="text-sm text-band-muted underline-offset-4 hover:text-band-text hover:underline">
              What it checks
            </a>
            {signedOut && (
              <a href={signInUrl("/")} className="btn btn-band" data-testid="band-sign-in">Sign in</a>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* The lattice: wood frame lines are the 1px gaps between paper panes. */}
        <section className="border-b-4 border-band bg-wood">
          <div className="mx-auto grid max-w-7xl gap-[3px] lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col justify-center bg-paper px-5 py-12 sm:px-8 lg:py-16 lg:pe-12">
              <h1 className="display text-[2.5rem] sm:text-[3.4rem] lg:text-[2.9rem] xl:text-[3.3rem]">
                Know what fits before you move it.
              </h1>
              <p className="mt-6 max-w-[34rem] text-lg text-pretty text-muted">
                Enter your room’s real measurements and your furniture’s. RoomFit checks every
                collision, door swing, the space you need to use each piece and the way in from
                the door, in plan and in 3D.
              </p>
              <div className="mt-8">{status}</div>
            </div>
            <SampleRoom />
          </div>
        </section>

        <section aria-labelledby="how-title" className="border-b-4 border-band bg-paper">
          <div className="mx-auto max-w-7xl px-5 pt-20 pb-6 sm:px-8">
            <h2 id="how-title" className="display max-w-3xl text-3xl sm:text-[2.75rem]">
              Measure once, then try everything
            </h2>
          </div>
          <div className="mx-auto max-w-7xl px-5 pb-20 sm:px-8">
            <ol className="grid gap-[2px] bg-band md:grid-cols-3">
              <li className="border-y-[10px] border-seam bg-straw-light px-6 py-7 sm:px-8">
                <p aria-hidden="true" className="display mb-5 text-5xl text-wood">1</p>
                <Step title="Draw the room you have">
                  Any shape: drag walls, cut a niche, set the ceiling. Doors with their swing,
                  windows with their sill, and fixed things like radiators.
                </Step>
                <dl className="mt-6 grid grid-cols-3 gap-px border border-band bg-band text-sm">
                  {[
                    ["Width", "360 cm"],
                    ["Depth", "320 cm"],
                    ["Ceiling", "260 cm"],
                  ].map(([label, value]) => (
                    <div key={label} className="bg-straw-light px-3 py-3">
                      <dt className="text-xs text-muted">{label}</dt>
                      <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
              <li className="border-y-[10px] border-seam bg-straw-light px-6 py-7 sm:px-8">
                <p aria-hidden="true" className="display mb-5 text-5xl text-wood">2</p>
                <Step title="Bring your furniture">
                  Type in what you measured, or start from catalog pieces in typical sizes.
                  Unmeasured sizes stay marked until you check them.
                </Step>
                <div className="mt-6 grid grid-cols-4 gap-px bg-wood/45" aria-hidden="true">
                  {STARTER.map((piece) => (
                    <div key={piece.shape} className="aspect-square bg-paper p-1.5">
                      <FurnitureThumbnail kind={piece.kind} shape={piece.shape}
                        widthMm={piece.size[0]} depthMm={piece.size[1]} heightMm={piece.size[2]}
                        finish={piece.finish} className="h-full w-full" />
                    </div>
                  ))}
                </div>
              </li>
              <li className="border-y-[10px] border-seam bg-straw-light px-6 py-7 sm:px-8">
                <p aria-hidden="true" className="display mb-5 text-5xl text-wood">3</p>
                <Step title="See what fits, and why not">
                  Every change is checked in a moment. Problems name the piece, the measurement
                  and what is in the way.
                </Step>
                <ul className="mt-6 space-y-px bg-line text-sm">
                  {problem.messages.slice(0, 2).map((message) => (
                    <li key={message} className="flex gap-2 bg-paper px-3 py-2.5">
                      <span className="mt-0.5 shrink-0 text-conflict"><ConflictIcon size={14} /></span>
                      {message}
                    </li>
                  ))}
                </ul>
              </li>
            </ol>
          </div>
        </section>

        <section aria-labelledby="arrange-title" className="border-b-4 border-band bg-straw-light">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div>
              <h2 id="arrange-title" className="display text-3xl sm:text-[2.75rem]">
                Stuck? Ask for layouts.
              </h2>
              <p className="mt-5 max-w-xl text-pretty text-muted">
                RoomFit searches arrangements of your own furniture and shows three that pass
                every check: one where each piece works best, one with the most clear floor,
                and one in between. Adding a single piece moves as little as possible. Nothing
                moves until you approve it, and one click undoes it.
              </p>
            </div>
            <dl className="self-start divide-y divide-wood border-y-2 border-band text-sm">
              <Fact term="No guessing">Every option is checked by the same engine as your own edits.</Fact>
              <Fact term="Honest when it can’t">It says when something won’t fit, with the measurements.</Fact>
              <Fact term="Your pieces stay put">Locked furniture, rugs and fixed things never move.</Fact>
              <Fact term="Share the result">A read-only link that expires, or a printed plan with a furniture list.</Fact>
            </dl>
          </div>
        </section>

        <section id="checks" aria-labelledby="checks-title" className="border-b-4 border-wood bg-paper">
          <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
            <h2 id="checks-title" className="display max-w-3xl text-3xl sm:text-[2.75rem]">
              What it checks, and what it doesn’t
            </h2>
            <p className="mt-4 max-w-2xl text-muted">
              A room is never called a fit while something is unchecked or unmeasured.
            </p>
            <div className="mt-10 grid border-band md:grid-cols-2 md:divide-x-4 md:divide-band">
              <div className="pb-8 md:pe-10 md:pb-0">
                <h3 className="section-title">Checked every time</h3>
                <ul className="mt-4 divide-y divide-line border-y border-line">
                  {CHECKED.map((check) => (
                    <li key={check} className="flex items-center gap-2.5 py-2.5">
                      <span className="text-valid"><CheckIcon size={16} /></span>
                      {CHECK_LABELS[check]}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="md:ps-10">
                <h3 className="section-title">Not checked: measure these yourself</h3>
                <ul className="mt-4 divide-y divide-line border-y border-line text-muted">
                  {NOT_CHECKED.map((item) => (
                    <li key={item} className="flex gap-2.5 py-2.5">
                      <span aria-hidden="true" className="mt-2.5 h-px w-3 shrink-0 bg-muted" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="band">
          <div className="mx-auto flex max-w-7xl flex-col items-start gap-8 px-5 py-20 sm:px-8 md:flex-row md:items-end md:justify-between">
            <h2 className="display max-w-2xl text-3xl text-band-text sm:text-5xl">
              Find out before the delivery van does.
            </h2>
            <div className="shrink-0">
              {signedOut && (
                <a href={signInUrl("/new")} className="btn btn-paper min-h-12 px-6 text-base">
                  Plan your room
                </a>
              )}
              <p className="mt-4 text-sm text-band-muted">
                Your rooms are private to your account.{" "}
                <a href="/privacy" className="text-band-text underline underline-offset-4">Privacy</a>
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-prose text-pretty text-muted">{children}</p>
    </>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-4 sm:grid-cols-[12rem_1fr] sm:gap-6">
      <dt className="font-semibold">{term}</dt>
      <dd className="text-muted">{children}</dd>
    </div>
  );
}
