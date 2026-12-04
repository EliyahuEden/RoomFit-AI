"use client";

import { useRef, useState, type ReactNode } from "react";

import { Wordmark } from "@/components/AppHeader";
import { CheckIcon } from "@/components/icons";
import { StatusBadge } from "@/components/StatusBadge";
import { CHECK_LABELS } from "@/features/studio/status";
import type { Scene } from "@/lib/scene/types";
import { signInUrl } from "@/lib/api";

import { SamplePlan, SampleRoom, STATES } from "./SampleRoom";

type Props = {
  /** Sign-in notices, loading and errors, shown above the call to action. */
  status: ReactNode;
  signedOut: boolean;
};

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
 * The welcome page for visitors who are not signed in. The room is the
 * interface: a lit sample bedroom on a graphite stage fills the first view,
 * real engine results beneath it, and the rest of the page explains plainly
 * what RoomFit checks and what it doesn't.
 */
export function LandingPage({ status, signedOut }: Props) {
  const problem = STATES[0]!;
  const passing = STATES.find((state) => state.errors === 0) ?? problem;
  const walls = { ...problem.scene, items: [] };
  const [exploring, setExploring] = useState(false);
  const stage = useRef<HTMLDivElement>(null);

  const explore = (on: boolean) => {
    setExploring(on);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => {
      // The layout switches at once; the stage fades up into its new size, so no frame resizes the 3D view.
      if (!still) {
        stage.current?.animate(
          [{ opacity: 0.35, transform: "scale(0.985)" }, { opacity: 1, transform: "none" }],
          { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        );
      }
      if (on) {
        stage.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
        stage.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
      } else {
        document.getElementById("start-designing")?.focus({ preventScroll: true });
      }
    });
  };

  const start = (id?: string) => (
    <a id={id} href={signInUrl("/new")} className="btn btn-accent btn-lg min-h-13 px-7 text-[1.0625rem] font-semibold">
      Start designing
    </a>
  );

  return (
    <div className="min-h-dvh bg-paper">
      <div className="night">
        <header>
          <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-4 px-5 py-4 sm:px-8">
            <Wordmark />
            <nav className="flex items-center gap-1 sm:gap-2" aria-label="Welcome">
              <button type="button" className="btn btn-quiet hidden text-band-muted hover:bg-band-text/8 hover:text-band-text sm:inline-flex"
                aria-expanded={exploring} aria-controls="demo" onClick={() => explore(!exploring)}>
                {exploring ? "Close demo" : "Explore demo"}
              </button>
              <a href="#checks" className="btn btn-quiet hidden text-band-muted hover:bg-band-text/8 hover:text-band-text md:inline-flex">
                What it checks
              </a>
              {signedOut && (
                <a href={signInUrl("/")} className="btn btn-band ms-1" data-testid="band-sign-in">Sign in</a>
              )}
            </nav>
          </div>
        </header>

        <main>
          <section aria-labelledby="hero-title"
            className={`mx-auto grid max-w-[90rem] gap-x-12 gap-y-10 px-5 pt-6 pb-16 sm:px-8 lg:pt-8 lg:pb-20 ${
              exploring ? "lg:grid-cols-[0fr_minmax(0,1fr)] lg:gap-x-0" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)]"
            }`}>
            <div className={`flex min-w-0 flex-col justify-center lg:pb-24 ${exploring ? "max-lg:hidden lg:invisible lg:overflow-hidden" : ""}`}
              inert={exploring || undefined}>
              <h1 id="hero-title" className="display text-[3.25rem] text-band-text sm:text-[4.5rem] lg:text-[4.25rem] xl:text-[5.25rem] 2xl:text-[5.75rem]">
                Your space.{" "}<br />Reimagined.
              </h1>
              <p className="mt-7 font-display text-2xl font-light tracking-[-0.01em] text-band-text sm:text-[1.75rem]">
                Design it. See it. Make it fit.
              </p>
              <p className="mt-4 max-w-md text-pretty text-band-muted">
                Draw your room to its real measurements and bring your own furniture. Every collision,
                door swing and walkway is checked as you go, in plan and in 3D.
              </p>
              <div className="mt-9 space-y-4">
                {status}
                {signedOut && (
                  <div className="flex flex-wrap items-center gap-3">
                    {start("start-designing")}
                    <button type="button" className="btn btn-band btn-lg min-h-13 px-6 text-[1.0625rem]"
                      aria-expanded={exploring} aria-controls="demo" onClick={() => explore(true)}>
                      Explore demo
                    </button>
                  </div>
                )}
                {signedOut && (
                  <p className="max-w-sm text-sm text-night-muted">
                    You sign in first. Your rooms are private to your account, and RoomFit never sees
                    your password.
                  </p>
                )}
              </div>
            </div>
            <div ref={stage} className="min-w-0 scroll-mt-4">
              <SampleRoom exploring={exploring} onExit={() => explore(false)} />
            </div>
          </section>
        </main>
      </div>

      <section aria-labelledby="how-title" className="bg-paper">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-28">
          <h2 id="how-title" className="display max-w-3xl text-4xl sm:text-5xl">
            Measure once, then try everything
          </h2>
          {/* One room, three moments: the payoff drawn largest, the two steps that lead to it beside it. */}
          <div className="mt-14 grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-1 lg:gap-8">
              <PlanStep scene={walls} label="Plan of the sample bedroom with walls, a door and a window only"
                title="Draw the room you have" className="aspect-[16/10]">
                Any shape: drag walls, cut a niche, set the ceiling. Doors with their swing,
                windows with their sill, and fixed things like radiators.
              </PlanStep>
              <PlanStep scene={problem.scene} label="The sample bedroom with its furniture placed"
                title="Bring your furniture" className="aspect-[16/10]">
                Type in what you measured, or start from catalog pieces in typical sizes.
                Unmeasured sizes stay marked until you check them.
              </PlanStep>
            </div>
            <PlanStep scene={problem.scene} conflictIds={new Set(problem.conflict_ids)} messages={problem.messages}
              label="The sample bedroom with the wardrobe's problem tagged on the plan"
              title="See what fits, and why not" className="aspect-[9/8] lg:aspect-auto lg:flex-1" tall>
              Every change is checked in a moment. Problems name the piece, the measurement
              and what is in the way.
            </PlanStep>
          </div>
        </div>
      </section>

      <section aria-labelledby="arrange-title" className="bg-straw-light">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
          <div>
            <h2 id="arrange-title" className="display text-4xl sm:text-5xl">
              Stuck? Ask for layouts.
            </h2>
            <p className="mt-5 max-w-xl text-pretty text-muted">
              RoomFit searches arrangements of your own furniture and shows three that pass
              every check: one where each piece works best, one with the most clear floor,
              and one in between. Adding a single piece moves as little as possible. Nothing
              moves until you approve it, and one click undoes it.
            </p>
            <dl className="mt-10 divide-y divide-ink/12 border-y border-ink/20 text-sm">
              <Fact term="No guessing">Every option is checked by the same engine as your own edits.</Fact>
              <Fact term="Honest when it can’t">It says when something won’t fit, with the measurements.</Fact>
              <Fact term="Your pieces stay put">Locked furniture, rugs and fixed things never move.</Fact>
              <Fact term="Share the result">A read-only link that expires, or a printed plan with a furniture list.</Fact>
            </dl>
          </div>
          {/* The same room as it is and arranged two ways, each with its result. */}
          <ul className="grid gap-4 self-start sm:grid-cols-2" aria-label="The sample bedroom as it is and three layout options">
            {STATES.map((state) => (
              <li key={state.id} className="float flex flex-col gap-3 p-3">
                <div className="relative aspect-[9/8] overflow-hidden rounded-sm bg-sheet">
                  <SamplePlan scene={state.scene} conflictIds={new Set(state.conflict_ids)} messages={[]}
                    label={`Plan of the sample bedroom: ${state.label}`} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-sm font-semibold">{state.label}</span>
                  <StatusBadge tone={state.errors > 0 ? "conflict" : "ok"}>
                    {state.errors > 0 ? `${state.errors} conflicts` : "Passes"}
                  </StatusBadge>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="checks" aria-labelledby="checks-title" className="bg-paper">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-28">
          <h2 id="checks-title" className="display max-w-3xl text-4xl sm:text-5xl">
            What it checks, and what it doesn’t
          </h2>
          <p className="mt-4 max-w-2xl text-muted">
            A room is never called a fit while something is unchecked or unmeasured.
          </p>
          <div className="mt-12 grid gap-10 md:grid-cols-2 md:gap-14">
            <div>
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
            <div>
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

      <section className="night">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-24 sm:px-8 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="flex flex-col items-start gap-8">
            <h2 className="display max-w-2xl text-4xl text-band-text sm:text-5xl">
              Find out before the delivery van does.
            </h2>
            <div>
              {signedOut && start()}
              <p className="mt-4 text-sm text-band-muted">
                Your rooms are private to your account.{" "}
                <a href="/privacy" className="text-band-text underline underline-offset-4">Privacy</a>
              </p>
            </div>
          </div>
          {/* The answer the page promises: the same room, arranged, passing. */}
          <figure className="rounded-xl bg-night-raised p-3">
            <div className="relative aspect-[9/8] overflow-hidden rounded-lg bg-sheet">
              <SamplePlan scene={passing.scene} conflictIds={new Set()} messages={[]}
                label={`Plan of the sample bedroom: ${passing.label}, passing every check`} />
            </div>
            <figcaption className="flex items-center gap-2 px-1 pt-3 text-sm text-band-text">
              <span className="text-[var(--color-valid-wash)]"><CheckIcon size={16} /></span>
              {passing.label}: passes every check
            </figcaption>
          </figure>
        </div>
      </section>
    </div>
  );
}

/** One moment of the sample room on paper, with what happens at that step. */
function PlanStep(props: {
  scene: Scene;
  conflictIds?: Set<string>;
  messages?: string[];
  label: string;
  title: string;
  className: string;
  tall?: boolean;
  children: ReactNode;
}) {
  return (
    <figure className={`flex flex-col gap-4 ${props.tall ? "lg:h-full" : ""}`}>
      <div className={`float relative overflow-hidden ${props.className}`}>
        <SamplePlan scene={props.scene} conflictIds={props.conflictIds ?? new Set()} messages={props.messages ?? []}
          label={props.label} />
      </div>
      <figcaption>
        <h3 className="text-lg font-semibold">{props.title}</h3>
        <p className="mt-1.5 max-w-prose text-pretty text-muted">{props.children}</p>
      </figcaption>
    </figure>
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
