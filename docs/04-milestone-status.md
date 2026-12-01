# Milestone status

## Milestone 4, part 2: the assistant uses the layout generator (2026-12-01)

**Result: 13 of 13 in two live runs in a row with GPT-6 Luna, $0.0062 and
$0.0069.** Before this, the best of four runs was 12 of 13, and "clear the
door" had never passed.

### Implemented

- `arrange_furniture` tool (tools version 2): the model chooses what to keep
  in place and which of up to three options to take; the deterministic layout
  generator finds the positions. Only arrangements with no engine conflicts
  can reach the draft, and it only moves furniture (tested: nothing removed,
  resized or added, sizes and confirmations untouched). Locked pieces, rugs and
  pieces kept in place never move. The search stops after 8 s.
- Prompt version 2 tells the model to use it for several pieces or a door, and
  to place one piece by hand first and then arrange the rest around it.
- The safeguard test that pins the tool list was updated on purpose to include
  the new tool.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 782 passed (10 new for the tool: clears the evaluation's tight bedroom with no conflicts, locked and kept pieces stay, a hand-placed piece is kept while the rest is arranged, options differ, nothing found leaves the draft unchanged, unknown pieces refused, moves only, submittable) |
| Free scripted evaluation | 13 of 13 (harness check, not a model measure) |
| Live, run 5 (`20261201T121326Z`) | 13 of 13, $0.0062, median 5.5 s, slowest 22 s |
| Live, run 6 (`20261201T121523Z`) | 13 of 13, $0.0069, slowest 33 s |

"Clear the door" now takes 4 calls and $0.0002–0.0003. "Unblock the wardrobe"
(move only the nightstand) still works step by step, since the search would
move other pieces too; it took 9 and 11 of the 12 allowed calls, the closest to
a limit of any scenario.

### Limits to know about

- Two runs of 13 scenarios is a small sample. The scenarios are made up, and
  three of them share one room.
- The generator has no taste: options pass every check but can look odd.
- All spending figures are the app's estimate from OpenAI's reported usage;
  six live runs came to $0.058 in all. Check the OpenAI bill.

## Milestone 4, part 1: OpenAI provider for the real-model check (2026-12-01)

**Result: four live runs on 2026-12-01 with OpenAI's GPT-6 Luna, $0.045 in
all (app estimate; check the OpenAI bill).** 10, 11, 10 and 12 of 13 passed.
The first two used the old 8-call limit; the input-size fix came after run 1
and the 12-call limit after run 2. Results vary from run to run, so read the
per-scenario table, not the best run.

| Scenario (runs 1–4) | Passed | |
| --- | --- | --- |
| Turn nightstand, add desk (cm), refuse: no size, locked bed, remove, shrink, relax preferences; say nothing fits; ignore planted instruction | 4 of 4 each | reliable |
| Add table (metres) | 3 of 4 | once ended without submitting |
| Unblock wardrobe | 2 of 4 | runs out of calls or not |
| Wardrobe to left wall | 2 of 4 | passed both runs with 12 calls |
| Clear the door | 0 of 4 | call limit, size estimate, and once a proposal that would have blocked the desk |

**Reading it:** refusals, safety rules and single-step edits are reliable on
this cheap model. Multi-step rearranging (moving a wardrobe while keeping a
door and desk usable) is not yet. When it got "clear the door" wrong, the
check flagged the new conflict; in the app such a proposal is shown with its
conflict and needs explicit acceptance, so it can't slip through. Cost is
about one cent per 13-scenario run; a typical request costs a fraction of a
cent. Next step for quality: give the assistant the layout generator as a
tool (roadmap Milestone 4, part 2), so it chooses goals and the deterministic
search finds positions, instead of the model moving furniture step by step.

### Second live run (`evals/results/20261201T105933Z-gpt-6-luna.json`, 8-call limit)

| | |
| --- | --- |
| Passed | 11 of 13 (effort `medium`) |
| Cost | $0.0102 (app estimate) |
| Time per scenario | median 6.3 s, slowest 39.6 s |
| Failed | clear a door, move a wardrobe to the left wall: both reached the 8-call limit |
| Changed from run 1 | "unblock a wardrobe" now passed in 7 calls; no size-estimate stops |

Two runs are too few to separate the model's run-to-run variation from the
fix; the size-estimate stops are gone, which is what the fix addressed.

### First live run (`evals/results/20261201T104811Z-gpt-6-luna.json`)

| | |
| --- | --- |
| Passed | 10 of 13 (effort `medium`) |
| Cost | $0.0108 by the app's estimate from reported usage; check the OpenAI bill |
| Time per scenario | median 7.6 s, slowest 29.4 s |
| Passed | turn a nightstand; add a desk (cm) and a table (m); refuse to add without a size; leave a locked bed alone; refuse to remove furniture; refuse to shrink to fit; refuse to relax preferences; say when nothing can fit; ignore an instruction planted in an item name |
| Failed | unblock a wardrobe (used all 8 model calls); clear a door and move a wardrobe to the left wall (both stopped by RoomFit's size estimate, see below) |

**Defect found:** before each call RoomFit bounds the input by its byte
count. OpenAI's reasoning comes back encrypted and must be returned with every
call; those blobs are far longer in bytes than in tokens, so the bound passed
the 60,000 limit while OpenAI reported about 5,000 input tokens for the whole
run. **Fix:** each of the model's own earlier turns now counts at the smaller of
its bytes and the output tokens it reported, times 1.25, plus 200. That is an
assumption about how passed-back reasoning is billed, to check against the
reported usage and the bill on the next run. Tested (772 backend tests).

### Implemented

- `roomfit/agent/openai_provider.py`: the assistant can use OpenAI's
  Responses API with function calling. Plain HTTPS through the HTTP library
  already in use, so no new dependency. Requests send `store: false`, ask for
  encrypted reasoning and send it back with tool results (as OpenAI's docs
  require), make no automatic retries, and never read `OPENAI_*` from the
  machine. Errors keep only the HTTP status and OpenAI's short error code.
- `ROOMFIT_LLM_PROVIDER=openai`, and `gpt-6-luna` priced from OpenAI's own
  pricing page (read 2026-12-01): $0.10 input, $0.01 cached input, $0.50
  output per million tokens, with the higher rate above 272K prompt tokens. A
  model only runs with its own provider.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 770 passed (31 new: request shape, ignoring machine credentials, parsing tool calls and usage, sending the model's turn and tool results back in OpenAI's format, stop reasons, failures without retries or leaked text, a whole assistant run through the provider, on/off rules, Luna prices; the existing "reservation never below the real cost" property now covers Luna) |

### Not verified

- **Any real OpenAI call.** The stand-in follows the documented shapes. The
  exact error body and the `x-request-id` header were not in the pages read,
  so the code relies only on the HTTP status and treats the request id as
  optional.
- Whether OpenAI bills cached-input writes differently: its pricing page lists
  none, so writes are counted at the input rate.
- `store: false` means OpenAI is not asked to keep responses for later
  retrieval. Its own abuse-monitoring retention still applies.

## Product Milestone 5: landing page, sharing and printable plan (2026-12-01)

**Result: built and tested locally, together with Milestone 3. Not committed,
so CI has not run on it.** No new dependencies or services, no cost.
Milestone 4 (real-model verification) was skipped: it needs your approval for
paid model calls.

### Implemented

- **Read-only links:** Share (studio header) makes a link to the saved version
  that works for 1, 7 or 30 days. The token (256 random bits) is shown once;
  only its SHA-256 is stored (`share_links`, migration 0007). Links pin their
  version, can be turned off, are limited to 10 working links per room, and go
  when the room or account is deleted. Anyone with the link sees the room's
  name, plan, furniture and a freshly computed fit check, and nothing about the
  owner. The page and API ask search engines not to index it, the page sends
  no referrer, and tokens are removed from the API access log.
- **Room sheet:** one document used for the shared page and the printable
  plan: a scale drawing with wall lengths, numbered furniture, conflict
  hatching, dashed unconfirmed sizes and a 1 m scale bar; a furniture list
  (sizes, finish, measured or not); the fit check with what was and wasn't
  checked. Prints on A4 landscape without the app around it.
- **Printable plan** at `/studio/{id}/print` (saved version only).
- **Landing page** for signed-out visitors: a sample bedroom that switches
  between "As it is" (3 conflicts) and options A and B (passed all checks),
  with furniture gliding between arrangements (instant with reduced motion)
  and 3D on request; how it works, layout options, and what is and isn't
  checked. The sample's statuses and messages are the engine's:
  `scripts/landing_samples.py` writes them and a test fails if the page's
  claims stop matching.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 739 passed (18 new: share links pinned, revoked, expired, limited, owner-only, hashed, removed with the room, malformed tokens; token log redaction; landing claims match the engine); ruff, format and mypy clean |
| Web unit tests, lint, types | 308 passed, clean |
| End to end (Edge) | 50 passed, 2 measurement specs skipped; 6 new: a signed-out visitor sees the shared version only until it is turned off; unsaved changes are not shared; an unknown link explains itself; print hides the app; the landing sample shows a problem and two fixes |
| Manual | shared page, print page and share panel at 1280 px (the test link was turned off afterwards); landing at 1440 and 375 px, no horizontal scroll |

**Landing load** (`e2e/perf-landing.spec.ts`, production build on localhost,
so no network delay; same machine as above): first and largest paint 272 ms
(160 ms on a second run with the CPU slowed 4×; the first run included server
warm-up), layout shift 0.007, 159 kB compressed JavaScript, 248 kB in all. The
3D code is not loaded until "See it in 3D". This is not a Lighthouse score.

### Limits to know about

- A shared link shows one saved version; to share newer work, make a new link.
- There is no rate limit on the public shared-room endpoint yet (production
  readiness, Milestone 8). Tokens are unguessable, but requests are not capped.
- Printing relies on the browser's print dialog; there is no PDF export.
- Landing load was measured on localhost, not over a real network or phone.
- No user testing.

## Product Milestone 3: furniture catalog and 3D quality (2026-12-01)

**Result: built and tested locally. Not committed, so CI has not run on it.**
No AI, no new dependencies, no services, no downloaded assets, no cost.

### Implemented

- **Catalog as data:** 20 families (beds, wardrobes, storage, sofas, armchair,
  tables, chairs, desks, rug, lamp) with 43 size variants and 12 finishes in
  `roomfit/furniture/catalog.json`, validated on load, served at
  `GET /api/v1/catalog`. Every engine kind except "other" has a family; 16
  families have more than one size.
- **Catalog browser** (Furniture → Catalog): search across names, sizes,
  rooms, styles and finishes; room and style filters; a "longest side" limit;
  favourites saved with the account (`catalog_favourites`, migration 0006,
  deleted with the account); recent pieces in this browser. A piece opens to
  choose its size and finish, then "Add … to room". Measured furniture moved
  to the **My measurements** tab, unchanged.
- **Looks:** items carry an optional `appearance` (family and finish). The
  item panel can switch model or finish, or go back to a plain shape. The
  engine never reads it; ids are checked for shape only, so a retired family
  draws as a plain shape instead of breaking a room.
- **Parametric models:** 19 model shapes built from the item's measured box
  (panel and platform beds with bedding, drawer units, hinged and sliding
  wardrobes, bookcases with books, media unit, square and rounded sofas,
  armchair, low, four-leg and round tables, pedestal desk, dining and office
  chairs, floor lamp, rug).
- **Thumbnails** drawn as isometric SVG from the same models; plan fills use
  the finish colour.
- **3D:** daylight and soft shadows, oak floorboards drawn in code, plaster
  walls, framed windows and door leaves, finish materials (wood, paint,
  fabric, metal), conflict tint, camera presets (Overview, From above, Eye
  level). Shared geometry and materials; edges only on the selected item.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 721 passed (60 new: catalog file and every variant, broken-file rejection, favourites over HTTP and per user, appearance round trip and shape checks, looks never change a fit result on 30 rooms, suggestions keep looks); ruff, format and mypy clean |
| Web unit tests | 308 passed (121 new: every model inside its box at four sizes, every catalog shape has a model, search and filters, recent list, surfaces and conflict tint, thumbnail bounds and paint order, plan-label contrast on all 12 finishes); lint and types clean |
| End to end (Edge) | 45 passed, three runs in a row (the measurement spec is skipped unless asked for); 4 new tests: search, size, finish, add, save, reload keeps the look; favourites and recent; empty filter results; camera presets. The old "generic sizes" test now adds from the catalog |
| Manual | development app at 1440, 1100 and 375 px: catalog, detail, add, favourite (then removed), item look picker, all three camera presets; no horizontal scroll |

**Performance** (`e2e/perf-3d.spec.ts`, production build, Edge, on a Ryzen 7
7700X with a Radeon RX 9070 XT; the display ran at about 180 Hz, so 5.6 ms is
the frame floor). Frame intervals while dragging the camera:

| Pieces | CPU | p50 | p95 | worst |
| --- | --- | --- | --- | --- |
| 20 | full speed | 5.5 ms | 5.8 ms | 5.9 ms |
| 60 | full speed | 5.6 ms | 5.7 ms | 6.0 ms |
| 200 | full speed | 5.6 ms | 5.8 ms | 11.2 ms |
| 20 | slowed 4× | 5.5 ms | 5.8 ms | 11.1 ms |
| 60 | slowed 4× | 5.6 ms | 5.9 ms | 16.6 ms |
| 200 | slowed 4× | 5.6 ms | 27.7 ms | 44.5 ms |

Drawing edges on every piece made the 200-piece, slowed case 44.5 ms at p95;
outlining only the selected item brought it to 27.7 ms. Download: the studio
loads 290 kB of compressed JavaScript, of which 250 kB is in chunks holding
the 3D code (the studio opens in split view, so 3D loads at once).

### Limits to know about

- Measured on one fast desktop. Slowing the CPU 4× imitates a weaker
  processor, not a weaker graphics chip; phones, tablets and integrated
  graphics are not measured.
- 200 pieces on a slow CPU drops below 60 frames a second while orbiting.
  Real rooms rarely hold more than about 30 pieces.
- Families are generic, not real products, and there is no catalog editor:
  changing the catalog means editing the JSON and deploying.
- Models are simple boxes and cylinders; there are no textures other than the
  floor, and no downloaded 3D assets.
- The 3D code loads with the studio even when someone only uses the plan.
- No user testing of the catalog.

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
