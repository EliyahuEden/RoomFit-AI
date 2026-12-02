import Link from "next/link";
import type { ReactNode } from "react";

import { Wordmark } from "@/components/AppHeader";
import { CautionIcon } from "@/components/icons";
import { isDraft, OPERATOR, PROCESSORS } from "@/lib/operator";

/** A missing operator detail, shown as a visible gap rather than made up. */
function Fill({ value, what }: { value: string | null; what: string }) {
  if (value) return <>{value}</>;
  return (
    <mark className="rounded bg-caution-wash px-1 text-caution" data-testid="missing-detail">
      [{what}]
    </mark>
  );
}

const KEPT: { what: string; why: string; until: ReactNode }[] = [
  {
    what: "Your sign-in identity: the sign-in service's id for you, and your email address if it shares one",
    why: "To recognise you when you sign in. The email is only shown to you; accounts are never matched by email",
    until: "You delete your account",
  },
  {
    what: "Signed-in sessions: a random code in a cookie, stored by us only as a scrambled hash",
    why: "To keep you signed in",
    until: "You sign out, after 24 hours without use, or after 7 days",
  },
  {
    what: "Your rooms: names, measurements, doors, windows, furniture and their positions, and every saved version",
    why: "To show, check and restore your rooms",
    until: "You delete the room or your account",
  },
  {
    what: "Photos of your rooms and furniture, with location, camera details and other hidden information removed; their main colours",
    why: "So you can look at them while planning, and colour your furniture",
    until: "You delete the photo, the room, the piece or your account. The file as uploaded is deleted as soon as it is cleaned, normally within seconds",
  },
  {
    what: "Saved furniture and favourite catalog pieces",
    why: "To add them to any of your rooms",
    until: "You delete them or your account",
  },
  {
    what: "Your preferences: the unit new rooms start in, and whether to reduce motion",
    why: "To show the app the way you chose",
    until: "You change them or delete your account",
  },
  {
    what: "Suggested changes you were shown, and whether you applied them",
    why: "So you can review and undo them",
    until: "You delete the room or your account",
  },
  {
    what: "Read-only links you make: when they expire, and a scrambled hash of the link",
    why: "So the link works, and stops working when it expires or you turn it off",
    until: "You delete the room or your account",
  },
  {
    what: "Assistant requests, only if the assistant is turned on: what you asked, its reply, the steps it took, and the cost of each call to the AI service",
    why: "To show you the result, to keep spending within limits, and to find faults",
    until: "You delete the room or your account. Cost records are kept without any link to you",
  },
  {
    what: "People you invite into a room, their role, and invitations you made (a scrambled hash of each link)",
    why: "So they can open or change the room, and the link works once",
    until: "You remove them, they leave, or the room or an account is deleted",
  },
  {
    what: "Comments on rooms, with who wrote them",
    why: "So everyone in the room can read them",
    until: "The author or the room's owner deletes them, or the room is deleted. A deleted account's comments stay, without a name",
  },
  {
    what: "Unexpected server errors: when, which kind of page or action, and where in the code it failed",
    why: "To find and fix faults. Nothing you typed or uploaded is recorded, and no account is linked",
    until: "30 days",
  },
  {
    what: "Server logs: your IP address, the page or action requested and when",
    why: "To keep the service running and secure, and to limit abuse",
    until: <>Kept by the hosting provider for <Fill value={OPERATOR.logRetention} what="log retention period" /></>,
  },
];

/** The privacy policy, written from what the code actually stores. */
export function PrivacyPage() {
  const draft = isDraft();
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark />
        <Link href="/" className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          Back to RoomFit
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-5 pb-20 sm:px-8">
        {draft && (
          <div role="note" data-testid="privacy-draft"
            className="mb-8 flex gap-2 rounded-lg bg-caution-wash p-4 text-sm text-caution">
            <span className="mt-0.5 shrink-0"><CautionIcon size={16} /></span>
            <p>
              <strong>Draft.</strong> The operator’s details are not filled in yet, and this text has
              not had a legal check. Don’t rely on it until both are done.
            </p>
          </div>
        )}

        <h1 className="font-display text-4xl font-medium tracking-[-0.02em]">Privacy</h1>
        <p className="mt-3 text-muted">
          In effect from <Fill value={OPERATOR.effectiveDate} what="date" />.
        </p>

        <div className="mt-10 max-w-[70ch] space-y-10 leading-relaxed">
          <Section title="The short version">
            <ul className="list-disc space-y-1.5 ps-5">
              <li>Your rooms, photos and furniture are private to your account, and to the people you invite.</li>
              <li>Nothing you make is public unless you make a read-only link to it.</li>
              <li>No adverts, no analytics or tracking scripts, and nothing is sold.</li>
              <li>Location and camera details are removed from photos before anyone can view them.</li>
              <li>Deleting your account deletes everything in it, straight away.</li>
            </ul>
          </Section>

          <Section title="Who is responsible">
            <p>
              RoomFit is run by <Fill value={OPERATOR.name} what="your name or company" />,{" "}
              <Fill value={OPERATOR.address} what="postal address" />, who is responsible for your
              data. For anything about privacy, including deleting or getting a copy of your data,
              write to <Fill value={OPERATOR.contact} what="contact email" />.
            </p>
          </Section>

          <Section title="What is kept, why, and for how long">
            <ul className="divide-y divide-line border-y border-line">
              {KEPT.map((row) => (
                <li key={row.what} className="space-y-1.5 py-3 text-sm" data-testid="kept-item">
                  <p className="font-semibold">{row.what}</p>
                  <dl className="grid gap-x-3 gap-y-1 text-muted sm:grid-cols-[4rem_1fr]">
                    <dt className="font-medium text-ink">Why</dt>
                    <dd>{row.why}</dd>
                    <dt className="font-medium text-ink">Until</dt>
                    <dd>{row.until}</dd>
                  </dl>
                </li>
              ))}
            </ul>
            <p>
              Database backups can hold deleted data for{" "}
              <Fill value={OPERATOR.backupRetention} what="backup retention period" /> before it is
              gone from them too.
            </p>
            <p>
              Your password, if you use one, is handled by the sign-in service. RoomFit never sees it.
            </p>
          </Section>

          <Section title="Why this is allowed">
            <p>
              Most of this is needed to provide the service you signed up for. Server logs and
              request limits protect the service and its users, which is a legitimate interest. The
              assistant is used only when you ask it something.
            </p>
          </Section>

          <Section title="The AI assistant">
            <p>
              The assistant is off unless the operator turns it on. When it is on and you ask it
              something, your request and your room’s measurements and furniture (names, sizes and
              positions) are sent to the AI service the operator has chosen. Your email, photos and
              other rooms are not. How long that service keeps it is set by its own terms. RoomFit
              itself does not use your data to train AI.
            </p>
          </Section>

          <Section title="Who else handles your data">
            <p>These services store or process data on RoomFit’s behalf:</p>
            <ul className="space-y-2">
              {PROCESSORS.map((service) => (
                <li key={service.name} className="border-t border-line pt-2">
                  <span className="font-semibold">{service.name}</span>
                  <span className="text-muted"> · {service.does}. Location: {service.where}.</span>
                </li>
              ))}
            </ul>
            <p>
              Some of these are companies based in the United States, so your data may be handled
              there, under the safeguards those companies offer.
            </p>
          </Section>

          <Section title="Inviting people">
            <p>
              When you invite someone into a room, they see its name, plan, furniture, history,
              suggestions, photos and comments; an editor can also change it. Each of you sees the
              email address of the people who write comments. If an editor deletes their account,
              the changes they saved stay in your room&apos;s history.
            </p>
          </Section>

          <Section title="Read-only links">
            <p>
              A link shows the room’s name and one saved version of its plan and furniture to anyone
              who has it, until it expires (after 1, 7 or 30 days) or you turn it off. It doesn’t
              show your name, email, photos or other rooms. Search engines are asked not to list
              shared rooms.
            </p>
          </Section>

          <Section title="Cookies and storage in your browser">
            <ul className="list-disc space-y-1.5 ps-5">
              <li>A sign-in cookie, for up to 10 minutes while you sign in.</li>
              <li>A session cookie that keeps you signed in. Scripts on the page can’t read it.</li>
              <li>
                The catalog pieces you used recently, kept only in your browser, never sent to us.
              </li>
            </ul>
            <p>There are no advertising, analytics or third-party cookies, so there is no cookie banner.</p>
          </Section>

          <Section title="Your choices and rights">
            <ul className="list-disc space-y-1.5 ps-5">
              <li>Delete a photo, a saved piece or a room at any time, in the app.</li>
              <li>
                Delete your account on the{" "}
                <Link href="/account" className="underline underline-offset-4">Account page</Link>.
                Everything in it is deleted straight away, and its photo files within minutes.
              </li>
              <li>
                Download a copy of your data on the{" "}
                <Link href="/account" className="underline underline-offset-4">Account page</Link>:
                every room and version, suggestions, saved furniture and preferences, with links to
                your photos.
              </li>
              <li>
                Ask for a correction, or anything else about how your data is used: write to{" "}
                <Fill value={OPERATOR.contact} what="contact email" />.
              </li>
              <li>
                If you think your data is mishandled, you can complain to your local data protection
                authority.
              </li>
            </ul>
          </Section>

          <Section title="How it is protected">
            <p>
              Connections are encrypted. Sign-in codes, share links and invitations are stored only as
              scrambled hashes. Photos are stored privately and only shown after a check. A room is
              visible only to its owner and the people they invite. Requests are limited per visitor
              to slow down abuse. The operator&apos;s admin view shows totals, error locations and the
              steps of assistant requests, not room contents, photos or what anyone typed.
            </p>
          </Section>

          <Section title="Children">
            <p>RoomFit is not meant for children under 16.</p>
          </Section>

          <Section title="Changes">
            <p>
              When this policy changes, the date at the top changes. Earlier versions are available
              on request.
            </p>
          </Section>
        </div>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}
