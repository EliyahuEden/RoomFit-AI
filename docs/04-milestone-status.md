# Milestone status

## Product Milestone 2: layout generator and comparison (2026-12-01)

**Result: built and tested locally. Not committed, so CI has not run on it.**
No AI, no new dependencies, no services, no cost. This is plan 05's Milestone D
(D-1 to D-4).

### Implemented

- **D-1, benchmark rooms:** 30 rooms in `apps/api/tests/layout/rooms.py`: 18
  ordinary, 7 crowded (including an L-shape, sliding and double doors, a locked
  wardrobe, a rug, a radiator), 4 provably impossible and 1 that is impossible
  but not provably so.
- **D-2, search:** `roomfit/layout/`: wall-anchored and grid candidates,
  static pruning with the engine's own door and access checks, budgeted seeded
  backtracking, partial engine checks after large items, and the full engine as
  the only judge of a finished layout.
- **D-3, variety and scores:** options must differ by wall, rotation or more
  than 500 mm for a large item. Scores are separate measurements: clear floor,
  spare access space, desk to window.
- **D-4, comparison:** Suggestions → Show layout options. A comparison screen
  shows up to three options with plans (including doors and windows), status
  and scores, reorderable by any score. Preview draws an option on the plan and
  in 3D with outlines of where things are now; choosing creates an ordinary
  proposal, so review, apply and undo are unchanged. "Show other options" uses
  the next seed.
- `POST /api/v1/projects/{id}/layouts`, one search per user at a time.

### Verified

| Check | Result |
| --- | --- |
| Benchmark gates (`scripts/layout_benchmark.py`, 3 seeds, 75 solvable runs) | at least one option 100% (gate 90%), two distinct 100% (gate 80%); slowest 1.4 s, median 0.3 s (gate 10 s), measured while other tests ran; 0 invalid options; 0 solvable rooms called impossible |
| Backend tests | 661 passed (new: 121 generator and score tests, 8 API tests); ruff, format and mypy clean |
| Safeguards | 9 removed one at a time (final engine check, distinctness, locked items, rugs, each of 4 proofs, node budget); the tests caught every one |
| Proof soundness | property test: a random arrangement that already fits is never called impossible |
| Same seed, same result | checked on three rooms, and over HTTP |
| Web unit tests, lint, types | 187 passed, clean |
| End to end (Edge) | 41 passed, three runs in a row; 3 new tests: compare → preview → review → apply → undo; unsaved work blocks asking; an impossible room explains why |
| Manual | development app at 1440 px and 375 px: comparison, preview, no horizontal scroll |

### Limits to know about

- Only right-angle rotations and fixed position steps are tried, so "none
  found" can happen when a layout exists. The app says so every time.
- Scores are geometry, not taste: nothing yet prefers a bed's headboard on a
  wall over its side, or a desk facing a window. Options can look odd though
  they pass every check.
- It rearranges what is there; it does not add or remove furniture.
- The benchmark rooms are made up, not measured homes. No user testing.
- The search runs inside the web request (at most about 10 s), which is fine
  locally but would need a job queue before public use.

## Product Milestone 1: design foundation and studio essentials (2026-11-30)

**Result: built and tested locally. Not committed, so CI has not run on it.** No
new services, dependencies or costs. The assistant is unchanged and still has
never been run against a real model.

### Implemented

- **Stone & Wood design system:** colour tokens, one tool sans plus a display
  serif for page titles, shared buttons and fields, authored SVG icons in place
  of text glyphs, status badges that always pair an icon with words, tabs, a
  confirm dialog, a split pane and an app header. Home, Account and every studio
  panel use them.
- **Studio:** split into a header, inventory and tab components. The right panel
  has Fit, Item, Suggestions and History tabs (selecting furniture opens Item).
  Split view has a draggable, keyboard-operable divider. The plan pans (drag
  empty space) and zooms (wheel, + / − / 0 keys, on-screen controls); view state
  only, never saved.
- **History:** every revision records why it exists (migration 0005). The
  History tab lists versions; viewing one is read-only with outlines showing
  what would move; restoring writes a new version under the same revision guard
  as a save, and is safe to retry.
- **Room measurements can be edited** for rectangles and L-shapes the app built,
  keeping the shape and cut-out corner so wall letters stay valid. Furniture
  never moves. A size that would leave a door or window off its wall cannot be
  applied and names the openings to move first. Any change clears the "every
  door, window and obstacle is added" confirmation. One undo step.
- **Dashboard:** room cards with a plan thumbnail, fit status, item and
  unmeasured counts; rename, duplicate (current scene only) and delete (with
  confirmation; permanent). Creating a room moved to `/new`.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 532 passed; ruff, format and mypy clean |
| Restore safeguards | 4 removed one at a time (stale guard, retry check, origin, missing revision); the tests caught every one |
| Web unit tests, lint, types | 182 passed (new: token contrast, room edits that leave openings off walls, camera maths), clean |
| End to end (Edge) | 38 passed, three runs in a row after the race fix below (one earlier run hit it); 4 new tests cover the dashboard, history restore and its unsaved-work block, room resizing, pan and zoom |
| Clean copy | web app from a fresh `npm ci`: types, lint and unit tests pass |
| Manual | development app at 1440 px and 375 px: no horizontal scroll; dev database migrated to 0005 |

### Defects found while testing

- The right-panel tabs were clipped at 1440 px; icons were removed from the tabs
  so all four labels fit.
- A long-standing race in an end-to-end test: it pressed keys before a preview
  had loaded, so on a slow run the keys edited the real room. The test now waits
  for the preview. (The app itself was behaving correctly.)

### Not done or not verified

- No user testing of the new layout. No screen-reader pass beyond ARIA roles and
  the automated tests.
- Room editing does not cover outlines other than the app's own rectangle and
  L-shape (none exist yet).
- Deleting a room is permanent; there is no trash or undo for it.
- CI has not run on this work (the last CI run, on `53af342`, passed).

## Milestone C, increments C-1 to C-5: agentic editing (2026-11-30)

**Result: built and tested against a local stand-in for the model API.
No real model has ever been called, so RoomFit has no verified AI feature and
Milestone C is not complete.** The assistant is off by default. No money was spent.

### Implemented

- **C-1:** scene schema 3 with locked items; seven furniture-only tools over a
  private draft.
- **C-2:** provider interface and Claude provider; on/off rules; cost ledger with
  reservations; per-run, per-user and monthly limits.
- **C-3:** agent loop with a named result for every ending; background runs with
  cancel; run, tool and cost records; privacy-safe logs.
- **C-4:** 13 scenarios and an evaluation harness with a cost-capped live mode.
- **C-5:** request box (only when enabled), progress, steps, cost, review with
  calculated changes, unverified reasons and unmet constraints.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 517 passed, five runs in a row |
| Safeguards | 20 removed one at a time; the tests caught every one |
| Model failures | timeout, dropped connection, 429, 529, 4xx, 5xx, unreadable and incomplete replies, refusal, cut-off tool call, repeated bad calls, crashing tool, limits, quotas, cancel, save during a run, lost process |
| Credentials | with fake machine credentials and address set, only RoomFit's key reached RoomFit's address |
| Hostile text | a script that obeys a planted instruction could not save, delete, move a locked item or name another project |
| Spending | forced-timing test: two requests cannot both take the last of a cap |
| Evaluation harness | 13/13 reference solutions pass; 8 kinds of bad behaviour are caught |
| Web unit tests, lint, types | 135 passed, clean |
| End to end | 34 passed on three runs, with the real SDK over HTTP to the stub |
| Clean copy | all of the above except the repeat runs and safeguard removal |
| Manual | on the development app the assistant is off with no controls; a stored schema 2 room opened as schema 3; the enabled review screen was checked from a test screenshot |

### Not verified

- **Anything about a real model:** whether the API accepts these requests and
  strict schemas, how reasoning blocks behave, success rate, quality, latency,
  token use, cost, and refusals. The stub follows the documented shapes; it is
  not proof.
- Billing for failed calls (see the architecture note).
- CI has not run on this or the approval workflow (neither is committed).
- No security review of the assistant or the approval workflow. No user testing.

### Gap found in the tests

The code locked the budget correctly, but removing that lock went unnoticed: the
random-timing test never hit the window in which parallel requests could pass a
cap. A forced-timing test now catches it.

### Money

At the default model, each call first **reserves about $0.19–0.20** (Sonnet 5.5:
about $0.10), mostly for the 8,000 output tokens allowed. The final charge is
usually lower and replaces the reservation. A cap below one reservation blocks
every run. Cost per whole run is an **unmeasured estimate** of $0.10–0.28 on Opus
5.5. The default daily cap per user is $1.00; the monthly cap defaults to zero,
which keeps the assistant off.

### To finish Milestone C (C-6): needs your approval

1. A Claude API key from a project with its own spending limit in the console.
2. A cap for the test. Suggested: $3.00, passed to `--max-cost-usd`.
3. Which model: `claude-opus-5-5` (configured) or `claude-sonnet-5-5` (half price).

Then: one supervised scenario to confirm the API accepts the requests; the full
set; fix what fails; compare models if wanted; one real request through the
screen. The results go here.

### Not built yet

Milestone D (layout generator), revision history and restore, and editing room
measurements. See the [plan](05-milestones-c-d-plan.md).

## Milestone C, part 1: approval workflow (2026-11-30)

**Result: suggest, preview, approve or reject, and undo work end to end, with no
AI.** Nothing calls a model, and the interface claims no AI features.

### Implemented

- Four furniture-only operations that cannot weaken any check.
- Proposals with apply, reject and undo, enforced on the server.
- Before-and-after comparison computed from the scenes: changes, fixed problems,
  new problems, and confirmations that would be lost.
- Review screen with old positions outlined, editing paused during preview, and
  an explicit tick before applying a result that still has conflicts.
- A local script that creates an example room with a hand-written suggestion.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 355 passed, on repeated runs |
| Approval guarantees | 15 removed one at a time; the tests caught every one |
| Operation limits | 600 random operation lists never changed the room, rules or access space, or granted a confirmation |
| Races | many applies at once write once; two proposals cannot both apply; apply against save never loses work; a decision arriving mid-apply waits (forced timing) |
| Web unit tests, lint, types | 135 passed, clean |
| End to end | 28 passed, on repeated runs |
| Clean copy | all of the above |
| Manual | previewed the example suggestion and checked the described move and fixes |

CI passed on GitHub for the previous commit, `7e46855` (identity, including Dex).
This work has **not** run there.

### Defects found and fixed while building

Each has a test that failed first.

1. **Removing an item and re-adding it under the same id dropped its access space,
   and the change list showed nothing.** The property test had been written to skip
   this case.
2. Without row locks a user could be told "rejected" while the room changed. The
   random-timing tests did not notice; a forced-timing test now does.
3. Opening a preview left the side panel scrolled away from the review controls.

Also: project reads now always refresh from the database, so a cached revision
number cannot be paired with a newer scene.

### Not in this part

- **No AI model**, tool calling, run tracing, token or cost accounting, quotas or
  language evaluation set.
- No locked items ("don't move the bed"). Worth adding before a model proposes.
- Suggestions cannot be edited before approval, or compared side by side
  (Milestone D).
- Old suggestions are never deleted; a room stops accepting them at 500.
- Only the API and the local script create suggestions.
- No security review of this part, and it has not been tried by real users.

### Next, as recorded after the approval workflow

Needs a model API key, a spending cap and a per-user daily limit. Build the quota
and cost cap **before** the first call.

## Milestone E0: identity (2026-11-30)

**Result: exit criteria met against a local test provider.** Cross-user tests
cover every route and account deletion works. **No hosted provider is connected,
and the app is still not ready to deploy.**

### Implemented

- Sign-in with OpenID Connect (authorization code with PKCE); Dex as the local
  provider.
- Server-side sessions, sign-out, idle and absolute expiry.
- Cross-site request protection, redirect-address validation, redaction of
  sign-in codes in the API access log.
- Account page with permanent account deletion.
- A session lost while editing keeps the unsaved work: sign in in a new tab, then
  save.
- The development placeholder identity is gone. The blanket "no production"
  interlock is replaced by a settings guard.
- A local-only script moves rooms made before sign-in to a test account.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 297 passed, on repeated runs |
| Sign-in attacks | forged, unsigned, algorithm-swapped, expired, wrong-issuer, wrong-audience and wrong-nonce tokens; state mismatch, replay, cross-browser callback, stolen code; all rejected |
| Route protection | built from the API description, so a new route is covered automatically |
| Test sensitivity | 22 protections removed one at a time; the tests caught every one |
| End to end, real Dex | 21 passed on repeated runs, including two-user isolation, replayed cookie after sign-out, session loss mid-edit, deletion |
| Web unit tests, lint, types | 130 passed, clean |
| Clean copy | all of the above |
| Manual | signed in on the development server; sign-in codes appear redacted in the API log |

**CI:** Milestones A and B, committed as `731390f`, passed the workflow on GitHub.
The E0 change to the end-to-end job (starting PostgreSQL and Dex with Compose)
has **not** run there yet. This supersedes the "never run" notes further down.

### Security review

A review of these changes found nothing at its bar for a high or medium finding.
It noted three weaker points, all now fixed, each with a test that failed first:
the sign-in cookie could be planted by a sibling subdomain; a public deployment
without `ROOMFIT_ENV=production` skipped the settings check; and the provider's
sign-out address was not checked. This was a review by the author of the code,
**not an independent security audit**.

### Needed before public use

- A hosted provider, tested for real: only Dex has been used.
- Rate limits on sign-in and the API.
- Scrub `/api/auth/callback` queries from web-server and proxy logs. Only the
  API's own access log is redacted.
- Data export, "sign out everywhere", and a recent sign-in before deletion.
- Privacy policy; how deletion reaches backups; whether to delete the login at the
  provider too.
- An independent security review.

## Milestone B: fit engine (2026-11-30)

**Result: exit criteria met for local development.** The PRD's bar (60 or more
golden scenes, no known hard overlap labelled valid, `valid` reachable only when
every check runs) is met. Still not deployable to the public: there is no
authentication.

### Implemented

| Area | What works |
| --- | --- |
| Schema version 2 | Doors, windows, fixed obstacles, elevation, rugs, per-item access space, planning preferences, half-millimetre positions; version 1 rooms are upgraded when read and never rewritten |
| Door movement | Hinged swing with the angle reached, walls included; sliding track |
| Access space | Any one of the listed sides; free depth reported with what limits it |
| Walking routes | From each door to each item's clear side, doors connected to each other, narrow doors, blocked entrances |
| Other checks | Obstacle collisions, height-aware overlap, window advice, tight fits |
| Status | `valid` is now reachable, only with all inputs and the user's confirmation; every skipped check says why |
| Interface | Room tab for doors, windows, obstacles, confirmation and preferences; access editor; door arcs, windows, obstacles and access zones on the plan; openings and obstacles in 3D |

### Verified

Windows 11, Python 3.12, Node 24, PostgreSQL 17 in Docker, Microsoft Edge. All
tests, lint, type checks and generated-file checks also passed from a clean copy
of only the files git would commit.

| Check | Result |
| --- | --- |
| Backend tests | 215 passed, five runs in a row |
| Golden scenes | 91, with expected results worked out by hand |
| Version 1 regression | all 27 Milestone A scenes keep the same failures after upgrade |
| Independent oracles | walking routes against a grid flood fill; door swing against circle arithmetic; access depth against integer intervals |
| Test sensitivity | 11 deliberately planted engine bugs; the tests caught all 11 |
| Web unit tests | 130 passed, including door geometry on the same vectors as the engine |
| End to end | 14 passed, on repeated runs |
| `ruff`, `mypy --strict`, ESLint, TypeScript | clean |
| Manual browser pass | the saved Milestone A room opened upgraded; a three-item bedroom showed a blocked door, blocked wardrobe access and an unreachable desk, checked by hand; no sideways scroll at 375 px |
| Engine time, local | median 20 to 28 ms at 50 items (max 34 ms); 187 to 403 ms at the 200-item limit |

**Not verified:** the CI workflow has never run on GitHub. No Firefox or Safari,
screen-reader, touch-device or weak-hardware testing. **The door, access and
walking models have not been tested against real homes or real users.**

### Defect found and fixed

With a shallow access requirement, someone standing **behind a thin partition**
counted as having reached the item, so an unreachable layout passed. It now has a
golden scene (`walkway_not_through_partition`).

### Limits to know about

The [modelling decisions](02-architecture.md#modelling-decisions) list what the
engine simplifies. The ones most likely to surprise a user:

- A chair drawn under a desk, or drawers under a desk, read as overlaps.
- An open door leaf does not narrow the walking route.
- Chairs never block access or walking.

### Incomplete

- Room measurements cannot be edited after creation.
- Doors, windows and obstacles are edited with forms, not by dragging. Obstacles
  cannot be rotated in the interface.
- Non-rectangular furniture is not supported.
- Rooms cannot be renamed, duplicated, archived or deleted. Old revisions cannot
  be browsed or restored.
- No AI, sharing, export, monitoring or deployment.
- The issue list is not grouped, so a crowded room produces a long list.

### Blocked

Nothing blocks the next phase's engineering. Needed from the product owner:

| Needed | For |
| --- | --- |
| Identity provider choice and credentials | Real authentication (phase E0) |
| Model API key, spending cap, per-user quota | Milestone C |
| Hosting, domain, managed PostgreSQL, error tracking, privacy text | Public beta |

### Next

The plan puts **E0, real identity,** before Milestone C, because AI quotas, tool
permissions and traces need a real user. It needs the provider choice. Five user
sessions on the door and access models are worth running before an AI agent
depends on them.

## Milestone A: geometry vertical slice (2026-11-30)

**Result: complete for local development.** Not deployable to the public: there
is no authentication.

### Implemented

| Area | What works |
| --- | --- |
| Rooms | Rectangle and L-shape (any cut-out corner), ceiling height, units cm, m, mm, live outline preview, validation with reasons |
| Furniture | Custom items; nine generic templates labelled unconfirmed until the user confirms them |
| 2D editor | Select, drag, snap to grid, walls and items, rotate, numeric editing, duplicate, remove, keyboard editing, wall lengths, free-gap measurements |
| 3D view | Same scene as the plan; parametric shapes held to measured sizes; orbit, select, conflict and selection highlighting; message if WebGL is unavailable |
| Checks | Item overlap, outside the walls, above the ceiling, unconfirmed sizes; problem areas drawn on the plan |
| History | Undo and redo (a drag is one step), 100 steps, in the open tab only |
| Persistence | PostgreSQL, append-only scene revisions, stale saves refused, safe retry of a save |
| API safeguards | Owner-scoped queries, strict input types, body, item and project limits, Host allowlist, no CORS, production start refused |
| Delivery | Setup instructions, pinned dependencies, OpenAPI contract, CI workflow |

### Verified

Run on Windows 11 with Python 3.12, Node 24, PostgreSQL 17 in Docker, and
Microsoft Edge. All also passed from a clean copy containing only the files git
would commit (one `npm ci` and a new virtual environment).

| Check | Result |
| --- | --- |
| Backend tests (`pytest`) | 83 passed: 27 golden scenes, footprint vectors, property tests (overlap and wall checks compared with integer arithmetic), model validation, API on real PostgreSQL including 8 concurrent writers and cross-user access |
| `ruff`, `mypy --strict` | clean |
| Web unit tests (Vitest) | 93 passed: units, undo history, snapping, gaps, placement, 2D and 3D parity, 3D envelope, camera framing |
| ESLint, TypeScript, production build | clean |
| End to end (Playwright, production build) | 9 passed. The first 8 passed three runs in a row before the ninth was added |
| Migration against models | no differences |
| Manual browser pass | L-shaped room, drag into a collision, 2D and 3D agree, undo and redo, save and reload identical; 375 px width has no sideways scroll |
| Validation time (engine only, local) | p95: 4.5 to 12 ms at 50 items; 68 to 255 ms at 200 items (upper figure is a crowded worst case) |

**Not verified:** the CI workflow has never run on GitHub (nothing was pushed).
No Firefox or Safari run. No screen-reader session or formal accessibility audit.
No real touch device. No 3D performance measurement on weak hardware. No user
testing.

### Defects found and fixed during this milestone

Each has a test.

1. A save could report a later writer's revision number, which would have let the
   next save silently overwrite that writer.
2. Snapping could pull a dragged item flush to the *outside* of a wall.
3. Free-gap lines could run through an overlapping or tilted neighbour.
4. Ctrl+S while typing a measurement did not save.
5. The 3D camera cropped the room in narrow panels.

### Incomplete

- **Not checked by the engine:** door swings, access space, walking routes,
  windows, fixed obstacles, fit margin, delivery path. For this reason no scene
  can currently be reported `valid`.
- Doors and windows cannot be entered. Room measurements cannot be edited after
  creation.
- All items are solid and floor-standing: a rug or wall shelf reads as a collision.
- Rooms cannot be renamed, duplicated, archived or deleted.
- Old revisions are stored but cannot be browsed or restored.
- An odd-sized item cannot fill an equally odd-sized gap exactly (see the
  [architecture note](02-architecture.md#6-geometry-engine-design)).
- 3D is view and select only.
- Golden scenes: 27 of the 60 the PRD asks for. Wardrobe access, blocked door and
  missing-measurement scenes need Milestone B features.
- No AI, sharing, export, monitoring or deployment. No Redis or object storage yet.
- Hebrew and RTL: not started. The layout mostly uses logical properties.

### Blocked

Nothing blocks Milestone B. Needed later:

| Needed | For |
| --- | --- |
| Identity provider choice and credentials | Real authentication, before any public deployment |
| Model API key, spending cap, per-user quota | Milestone C |
| Hosting, domain, managed PostgreSQL, error tracking, privacy text | Public beta |

### Next, as recorded at the end of Milestone A

1. Scene schema version 2 with an upgrader: doors, windows, obstacles, elevation,
   half-millimetre or margin handling.
2. Door swing, then per-face access zones, then walkway reachability from the door.
3. Tight-fit warning.
4. Golden scenes to 60 or more; make `valid` reachable only when every check runs.

Open decision before step 1: which door types P0 supports. The proposed default
is hinged and sliding.
