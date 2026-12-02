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

/** The welcome page for visitors who are not signed in. */
export function LandingPage({ status, signedOut }: Props) {
  const problem = STATES[0]!;
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark />
        <a href="#checks" className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          What it checks
        </a>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-6 pb-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:pt-12">
          <div className="max-w-xl">
            <h1 className="font-display text-5xl leading-[1.02] font-medium tracking-[-0.025em] text-balance sm:text-6xl">
              Know what fits before you move it.
            </h1>
            <p className="mt-6 text-lg text-pretty text-muted">
              Enter your room’s real measurements and your furniture’s. RoomFit checks every
              collision, door swing, the space you need to use each piece and the way in from the
              door, in plan and in 3D.
            </p>
            <div className="mt-8">{status}</div>
          </div>
          <SampleRoom />
        </section>

        <section aria-labelledby="how-title" className="border-y border-line bg-sheet">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <h2 id="how-title" className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
              Measure once, then try everything
            </h2>
            <ol className="mt-12 grid gap-12 md:grid-cols-3 md:gap-10">
              <li>
                <Step title="Draw the room you have">
                  Rectangle or L-shape, ceiling height, doors with their swing, windows with their
                  sill, and fixed things like radiators.
                </Step>
                <dl className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line text-sm">
                  {[
                    ["Width", "360 cm"],
                    ["Depth", "320 cm"],
                    ["Ceiling", "260 cm"],
                  ].map(([label, value]) => (
                    <div key={label} className="bg-paper px-3 py-2.5">
                      <dt className="text-xs text-muted">{label}</dt>
                      <dd className="font-semibold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
              <li>
                <Step title="Bring your furniture">
                  Type in what you measured, or start from 20 catalog pieces in typical sizes and
                  finishes. Unmeasured sizes stay marked until you check them.
                </Step>
                <div className="mt-5 grid grid-cols-4 gap-2" aria-hidden="true">
                  {STARTER.map((piece) => (
                    <div key={piece.shape} className="aspect-square rounded-lg bg-paper p-1.5">
                      <FurnitureThumbnail kind={piece.kind} shape={piece.shape}
                        widthMm={piece.size[0]} depthMm={piece.size[1]} heightMm={piece.size[2]}
                        finish={piece.finish} className="h-full w-full" />
                    </div>
                  ))}
                </div>
              </li>
              <li>
                <Step title="See what fits, and why not">
                  Every change is checked in a moment. Problems name the piece, the measurement
                  and what is in the way.
                </Step>
                <ul className="mt-5 space-y-2 text-sm">
                  {problem.messages.slice(0, 2).map((message) => (
                    <li key={message} className="flex gap-2 rounded-lg bg-paper px-3 py-2.5">
                      <span className="mt-0.5 shrink-0 text-conflict"><ConflictIcon size={14} /></span>
                      {message}
                    </li>
                  ))}
                </ul>
              </li>
            </ol>
          </div>
        </section>

        <section aria-labelledby="arrange-title" className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 md:grid-cols-2">
          <div>
            <h2 id="arrange-title" className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
              Stuck? Ask for layouts.
            </h2>
            <p className="mt-5 text-pretty text-muted">
              RoomFit searches arrangements of your own furniture and shows up to three that pass
              every check, side by side, with the clear floor and spare space each one leaves.
              Nothing moves until you approve it, and one click undoes it.
            </p>
          </div>
          <dl className="grid content-start gap-4 text-sm sm:grid-cols-2">
            <Fact term="No guessing">Every option is checked by the same engine as your own edits.</Fact>
            <Fact term="Honest when it can’t">It says when a room can’t work, and why, only when it can prove it.</Fact>
            <Fact term="Your pieces stay put">Locked furniture, rugs and fixed things never move.</Fact>
            <Fact term="Share the result">A read-only link that expires, or a printed plan with a furniture list.</Fact>
          </dl>
        </section>

        <section id="checks" aria-labelledby="checks-title" className="border-t border-line bg-sheet">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <h2 id="checks-title" className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
              What it checks, and what it doesn’t
            </h2>
            <p className="mt-4 max-w-2xl text-muted">
              A room is never called a fit while something is unchecked or unmeasured.
            </p>
            <div className="mt-10 grid gap-10 md:grid-cols-2">
              <div>
                <h3 className="section-title">Checked every time</h3>
                <ul className="mt-3 space-y-2">
                  {CHECKED.map((check) => (
                    <li key={check} className="flex items-center gap-2">
                      <span className="text-valid"><CheckIcon size={16} /></span>
                      {CHECK_LABELS[check]}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="section-title">Not checked: measure these yourself</h3>
                <ul className="mt-3 space-y-2 text-muted">
                  {NOT_CHECKED.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span aria-hidden="true" className="mt-2.5 h-px w-3 shrink-0 bg-muted" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20 text-center sm:px-8">
          <h2 className="font-display text-3xl font-medium tracking-[-0.02em] text-balance sm:text-4xl">
            Find out before the delivery van does.
          </h2>
          {signedOut && (
            <a href={signInUrl("/new")} className="btn btn-primary mt-8 min-h-11 px-5 text-base">
              Plan your room
            </a>
          )}
          <p className="mt-4 text-sm text-muted">
            Your rooms are private to your account.{" "}
            <a href="/privacy" className="underline underline-offset-4 hover:text-ink">Privacy</a>
          </p>
        </section>
      </main>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-2 text-pretty text-muted">{children}</p>
    </>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-3">
      <dt className="font-semibold">{term}</dt>
      <dd className="mt-1 text-muted">{children}</dd>
    </div>
  );
}
