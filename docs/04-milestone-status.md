# Milestone status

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
