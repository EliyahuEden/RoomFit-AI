# Architecture

Status key used in this document: **[A]**, **[B]**, **[E0]** and **[C]** mark
what exists as of those milestones. [C] has been checked against one real model, OpenAI's GPT-6 Luna [M4]. Everything else is design, not code. Current verified state: [04-milestone-status.md](04-milestone-status.md).

## 1. System overview

```text
Browser (Next.js, React, TypeScript)
  Scene store (reducer + undo history)  ── single in-memory SceneDocument [A]
     ├── 2D plan (SVG, viewBox in mm)   [A]
     └── 3D view (three.js / R3F)       [A]
          │  same-origin /api/* (Next rewrite) [A]
          ▼
FastAPI [A]
  OIDC sign-in, server sessions [E0] → ownership-scoped repository → PostgreSQL [A]
  geometry engine (pure Python, no I/O)  [A]
  layout generator, agent orchestrator   (Milestones C, D)
          │
          ▼
Redis queue → workers (Milestone D)      Object storage (Milestone E/F)
```

### Key decisions

| # | Decision | Reason | Cost / revisit when |
| --- | --- | --- | --- |
| D1 | **One geometry engine, in Python.** The browser never decides validity; it calls `POST /validate` (debounced) while editing | Two implementations drift, and drift here means telling a user furniture fits when it does not | A network round trip while editing. If production latency hurts, port to TS **only** with the shared golden fixtures as the gate |
| D2 | The browser computes footprints **for drawing only**, checked against the same cases as the engine (`contracts/footprint-cases.json`) | 2D and 3D must show exactly what the engine evaluates | Two tiny functions to keep in step; a test fails if they drift |
| D3 | **Integer millimetres**, integer degrees, in the domain model. Units convert only at the UI boundary | No accumulating float error; exact equality after save/reload | Sub-millimetre precision is unavailable, and not meaningful here |
| D4 | The scene is a **versioned JSON document**; revisions are append-only rows | Atomic save, exact reload, cheap history, easy candidate copies | Cross-scene queries need JSONB operators or projections |
| D5 | **Optimistic concurrency** with `expected_revision`, enforced by a conditional `UPDATE` | No lost updates from two tabs or from an agent proposal on a stale scene | Client must handle 409 |
| D6 | API types are **generated** from OpenAPI | Contract drift fails CI | A generation step |
| D7 | Shapely (GEOS) for polygon operations | Mature, handles non-convex rooms; writing this by hand is a bug source | A native dependency |
| D8 | No Redis, workers, or object storage until a feature needs them | No unused infrastructure | Added in Milestone D |

## 2. Repository structure

```text
RoomFit-AI/
  apps/
    api/
      roomfit/
        geometry/        pure engine: no FastAPI or database imports
          checks/        one module per check: basic, doors, access, walkway, tight fit
          upgrade.py     stored documents from older schema versions
        api/             routers, request/response schemas, error mapping
        db/              SQLAlchemy models, session, repository, accounts, proposals
        proposals/       allowed operations and before/after comparison (pure)
        agent/           tools, loop, provider interface, Claude provider, prices
      evals/             authored scenarios and the evaluation harness
        auth.py          current-user dependency
        oidc.py          OpenID Connect client
        config.py        environment settings
        catalog.py       generic furniture templates
        main.py          app factory
      migrations/        Alembic
      tests/
        fixtures/golden/ one JSON scene + expected result per file
    web/
      src/
        app/             routes: "/" (rooms), "/studio/[projectId]"
        features/
          projects/      room list and room setup
          studio/        2D plan, 3D view, library, inspector, fit panel
        lib/             API client, generated types, units, footprint, scene store
      e2e/               Playwright
  contracts/             cross-language test vectors, OpenAPI snapshot
  infra/dex/             local test sign-in provider
  docs/
  scripts/               developer and CI helpers
  compose.yaml           PostgreSQL for local development
  .github/workflows/     CI
```

Later: `roomfit/layout/` (candidate generation), `roomfit/agent/` (tools,
orchestrator, tracing), `roomfit/worker/`, `apps/api/evals/`.

## 3. Component architecture

### Backend layering
`api → services/repository → db`, and `api → geometry`. `geometry` imports
nothing else from the application. The agent (later) calls the same service
functions as the HTTP routes, so it can never have more power than the user.

### Frontend

```text
StudioPage
  StudioHeader        name, fit status, undo/redo, units, save state
  Library             catalog browser [M3] + custom measured item
  Workspace
    PlanView2D        pointer + keyboard editing, snapping, dimensions, conflicts
    RoomView3D        orbit, camera presets, select, conflicts (lazy-loaded) [M3]
  SidePanel
    ItemInspector     numeric editing, dimension confirmation
    FitPanel          issues, checks performed, checks not performed
  hooks: useSceneEditor (store), useLiveValidation, useSaveScene
```

State rules:
- `SceneDocument` is the only source of positions. Neither view stores its own.
- Selection, camera, and view mode are UI state and are never saved in the scene.
- Every mutation is a named reducer action. A drag is **one** undo step.
- Validation responses carry the scene they were computed for; stale responses are
  discarded, and the status shows "checking" rather than an old result.

### Design direction
The floor plan is the hero, drawn like a good architectural drawing: warm paper
background, charcoal ink, thin dimension lines, one accent colour for selection,
and red reserved for hard conflicts. Status is never conveyed by colour alone.
Motion is short and functional and respects `prefers-reduced-motion`.

**Stone & Wood tokens [M1]** live in `apps/web/src/app/globals.css` as Tailwind
theme colours: paper, sheet, wash and line for surfaces; ink and muted for text;
olive `accent` for selection and primary actions; `wood` for doors and warm
detail; `conflict`, `caution` and `valid` for status, each with a wash. Every text
pairing is checked for WCAG AA contrast by `src/lib/design-tokens.test.ts`.
Shared pieces are in `src/components`: authored SVG icons (no text glyphs),
`StatusBadge` (status always has an icon and words), ARIA `Tabs`, `SplitPane`,
`ConfirmDialog` and `AppHeader`. One sans (Instrument Sans) runs the tool;
Fraunces is used only for page titles outside the studio.

**Studio layout [M1]:** left panel edits furniture or the room; the centre shows
the plan, 3D or both side by side with a draggable, keyboard-operable divider; the
right panel has Fit, Item, Suggestions and History tabs, all kept mounted so
typed text survives switching. Previewing a suggestion and viewing an older
version share one read-only "viewing" mode: the editor's own scene is untouched
and editing is paused. Plan pan and zoom are view state (`lib/scene/camera.ts`),
never saved.

## Identity and access [E0]

```text
browser ──GET /api/auth/login──► API: new state, nonce, PKCE verifier
                                  (held in a 10-minute HttpOnly cookie)
        ◄──302──────────────────  to the provider
provider: the user signs in there; RoomFit never sees a password
        ──GET /api/auth/callback?code&state──► API
             state must match this browser's cookie
             code + verifier + client secret ──► provider ──► ID token
             verify signature (RS256 or ES256 only), issuer, audience,
             expiry, nonce
             find or create the user by (issuer, subject)
        ◄── session cookie: random, HttpOnly, SameSite=Lax
```

- **No tokens in the browser.** It holds an opaque session value; the database
  holds its hash. Sign-out and account deletion revoke on the server. Sessions
  end after 24 idle hours or 7 days. Provider tokens are not stored.
- **Accounts are keyed on (issuer, subject), never email.**
- **Cross-site requests:** every state-changing request must carry the site's own
  `Origin`.
- **On HTTPS** both cookies use the `__Host-` prefix and are `Secure`.
- **Authorization:** every project query filters by owner; another user's room
  answers 404, the same as a missing one.
- **Start-up guard:** with a non-local public address, or `ROOMFIT_ENV=production`,
  the API refuses to start on HTTP, loopback addresses, the test client or secret,
  local database credentials, or local-only or wildcard allowed hosts.
- **Rate limits [M8]:** per client address, in each API process's memory:
  sign-in 20 then one per 15 s, shared links 60 then 1/s, the rest of the API
  600 then 10/s; health checks exempt. The start-up guard refuses them off.
  The visitor's address comes from the web server (`x-roomfit-client-ip`,
  taken `ROOMFIT_PROXY_HOPS` entries from the right of `X-Forwarded-For`) and
  is believed only with the shared `ROOMFIT_PROXY_SECRET`; otherwise the
  connection's address is used. The health check skips the Host check so a
  platform can probe it.
- **Content-Security-Policy [M8]:** `src/proxy.ts` sets a per-request nonce;
  scripts need it (`'strict-dynamic'`), nothing loads from other origins, no
  framing. Pages render per request for that reason.
- Any standard provider can replace Dex through settings. Switching providers
  later changes every (issuer, subject) pair, so existing accounts would need a
  deliberate migration.

## 4. Database design

### Milestone A [A]

```text
users            id uuid PK · created_at
projects         id uuid PK · owner_id FK→users (indexed) · name
                 current_revision int · archived_at · created_at · updated_at
scene_revisions  PK (project_id, revision) · project_id FK→projects CASCADE
                 schema_version int · document jsonb · created_by FK→users
                 created_at
```

Save is one transaction:
`UPDATE projects SET current_revision = n+1 WHERE id=? AND owner_id=? AND current_revision=n`.
Zero rows means a 409. Otherwise the revision row is inserted.

The validation report is **derived, never stored as truth**. It is recomputed on
load, so an engine fix applies to old scenes. Later, candidate records store the
report with its `engine_version` for audit.

### History [M1]

`scene_revisions.origin` (migration 0005) records why each revision exists:
`created`, `edit`, `suggestion`, `undo` or `restore`; rows from before 0005 are
null and shown as "Saved". Restoring copies an older document forward as a new
revision under the same `expected_revision` guard as a save, so nothing is ever
rewritten or deleted. A restore retried after success returns the same result
rather than writing twice. The history list returns the latest 200 revisions.
Deleting a project is a hard delete that cascades to its revisions and proposals;
duplicating copies only the current scene, as revision 1 of a new project.

**Editing room measurements** happens in the browser as one undoable `setRoom`
action and is saved like any other edit. Only outlines the app itself built
(rectangle, or L with a known corner) can be resized, so wall numbers and the
openings measured along them stay meaningful. Furniture never moves; anything
now outside the walls shows up as a conflict. A size that would leave a door or
window off its wall cannot be applied, and any change clears the "every door,
window and obstacle is added" confirmation.

### Identity [E0]

```text
identities       id uuid PK · user_id FK→users CASCADE · issuer · subject
                 email (display only) · created_at · UNIQUE (issuer, subject)
user_sessions    token_hash PK · user_id FK→users CASCADE · created_at
                 last_seen_at · expires_at
```

Deleting a user cascades to identities, sessions, projects and revisions. When
projects gain collaborators (Phase F), `scene_revisions.created_by` must stop
cascading, or one member's deletion would remove shared history.

### Later tables

| Milestone | Tables |
| --- | --- |
| D | `layout_runs` (outcome, search budget, constraints), `layout_candidates`, `evaluation_cases`, `evaluation_results` |
| E | `project_members`, `share_links` (token_hash, revision pin, expires_at, revoked_at), `usage_counters` |
| F | `assets` (owner, storage key, checksum, license, delete_after) |

`Room`, `Wall`, `Opening`, and `FurnitureItem` stay **inside** the scene document
rather than as tables, so a revision is always self-consistent. Walls are derived
from the room polygon; openings reference a wall by edge index plus offset.

### Scene document, schema version 3 [C]

```json
{
  "schema_version": 3,
  "display_unit": "cm",
  "room": {
    "vertices": [{"x_mm":0,"y_mm":0},{"x_mm":4000,"y_mm":0},
                 {"x_mm":4000,"y_mm":3000},{"x_mm":0,"y_mm":3000}],
    "ceiling_height_mm": 2600,
    "openings": [{
      "kind": "door", "id": "d1", "name": "Door 1",
      "wall_index": 2, "offset_mm": 2900, "width_mm": 900, "height_mm": 2000,
      "door_type": "hinged", "hinge": "far", "swing": "inward",
      "open_angle_deg": 90, "track_depth_mm": 0
    }],
    "features_confirmed": true
  },
  "items": [{
    "id": "b6c0", "name": "Double bed", "kind": "bed",
    "width_mm": 1400, "depth_mm": 2000, "height_mm": 500, "elevation_mm": 0,
    "x_mm": 700, "y_mm": 1000, "rotation_deg": 0,
    "dimension_source": "user_confirmed",
    "access": [{"faces": ["left","right"], "depth_mm": 600}],
    "locked": false,
    "appearance": {"family_id": "panel-bed", "finish_id": "oak"}
  }],
  "obstacles": [],
  "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100}
}
```

Coordinate convention: plan x points right and y points down. `x_mm, y_mm` is the
footprint **centre** and may be a half millimetre, so an odd-sized item can sit
exactly on an edge. Sizes are whole millimetres. Rotation is clockwise as seen
from above. In 3D, plan x maps to world X, plan y to world Z, height to Y, and the
three.js Y rotation is the negated plan rotation. An opening's `offset_mm` is
measured from the wall's left or top end, whatever order the corners are listed in.

**Upgrades:** stored revisions are never rewritten. Version 2 added doors,
obstacles and access; version 3 added `locked`, which suggestions cannot override
and the engine ignores. `appearance` [M3] was added inside version 3 as an
optional field (missing means none), because documents without it are unchanged
and nothing physical depends on it. Older documents are upgraded each time they are read, and the upgrade invents nothing: no openings,
no obstacles, no access settings, and features unconfirmed. A schema change needs
a new version and a tested upgrader.

## 5. AI agent architecture (built; checked against GPT-6 Luna, see 04)

### Principles
- One supervisor with typed tools. No multi-agent split without measured benefit.
- The model never writes coordinates to the database and never runs code.
- The model **does not judge validity**. Only the engine's report does, and the UI
  renders that report directly, not the model's paraphrase of it.
- No model output reaches the saved scene without a user clicking Apply.

### Flow

```text
request ─► create agent_run (quota + cost check)
        ─► model parses intent ─► SceneEditRequest / LayoutPreferences (strict schema)
        ─► tools act on a CandidateScene: a copy bound to base_revision
        ─► engine validates the candidate
        ─► proposal { operations[], diff, report, base_revision }
        ─► user previews (ghost overlay in 2D and 3D)
        ─► Apply(proposal_id, expected_revision, idempotency_key)
             server re-validates with the current engine, commits a new revision
        ─► Undo = commit the base document as a further revision
```

### Operations, not documents [C]
A suggestion is a list from a closed set: `move_item`, `add_item`, `remove_item`,
`set_dimensions`. (`set_material` waits until materials exist.) They **can only
change furniture**:

- Nothing can touch the room, openings, obstacles, preferences, display unit or
  the "everything is entered" confirmation.
- An existing item's access space cannot change.
- Nothing can mark a size as confirmed. Added or resized items are unconfirmed.
- A new item cannot reuse the id of any item that was there before, so swapping
  one out always shows as a removal plus an addition.

Without these limits a suggestion could make a layout "pass" by weakening what is
checked. All operations apply or none do, and the result is validated as a whole.

### Approval workflow [C]

```text
pending ──apply──► applied ──undo──► undone
   └─────reject──► rejected
```

| Guarantee | How |
| --- | --- |
| Proposing changes nothing | Only apply and undo write a scene revision |
| The user approves what they saw | Apply takes the revision under review; it must equal the proposal's base and the room's current revision |
| Nothing from the client is written | Apply rebuilds the scene from stored operations and re-validates with the current engine |
| Conflicts are never applied quietly | Remaining errors need `accept_conflicts: true`, a real boolean |
| One decision wins | Row locks on the project and proposal; saves wait on the same row |
| Retries are safe | Repeating apply, reject or undo changes nothing more |
| Undo never discards later work | Only while the applied revision is still the latest; it writes a new revision |
| The summary can't mislead | "What changes", "fixes" and "new problems" are computed from the two scenes and engine reports |

`source` and `state` are set only by the server. Proposals record who, when, the
operations, the engine version and the status at creation. The status shown is
always recomputed.

In the editor a preview sits **beside** the user's scene and never modifies it.
Editing, saving and shortcuts are paused, and unsaved changes block applying.

Storage: `proposals` (id, project_id, created_by, title, source, operations jsonb,
base_revision, applied_revision, engine_version, status_at_creation, state,
created_at, decided_at). Limits: 50 operations each, 20 waiting per room version,
500 per room.

Routes under `/api/v1/projects/{id}/proposals`: create, list, get, `apply`,
`reject`, `undo`.

### Tools [C]

| Tool | Effect |
| --- | --- |
| `get_room_scene` | read the draft; furniture as aliases `f1`, `f2`; no ids, project name or user details |
| `check_fit` | run the engine on the draft; includes what the draft fixes and introduces |
| `move_furniture`, `rotate_furniture` | change the draft only; locked items refused |
| `add_furniture` | at most 5; sizes unconfirmed |
| `arrange_furniture` [M4] | runs the deterministic layout generator on the draft (option 1–3, plus pieces to keep in place); only arrangements with no engine conflicts reach the draft; moves only |
| `start_over` | discard the draft |
| `submit_proposal` | create a pending proposal; a reason is required for each changed item |

There is **no remove, resize, apply or save tool**, unlike the PRD's table: a
model could otherwise solve a room by deleting or shrinking real furniture, and
approval must not be something a model can reach. Definitions use `strict: true`.
Strict schemas cannot express numeric or length limits, so every argument is also
validated by the server. Bad calls return a structured error the model can act on.

### Provider and spending [C]

- One narrow interface (`complete(system, tools, messages, timeout)`) and two
  implementations: Anthropic through its official SDK, and OpenAI's Responses
  API over plain HTTPS (`openai_provider.py`, no SDK, no new dependency).
  Key and base URL are always explicit; neither reads `ANTHROPIC_*` or
  `OPENAI_*` from the machine. No forced tool choice, no `temperature`, no
  automatic retries. Assistant turns are echoed back unchanged in the vendor's
  own format; the OpenAI provider translates the loop's neutral messages
  (user text, tool results) into input items. OpenAI requests send
  `store: false` and get reasoning back encrypted, as its docs require for
  passing reasoning back with tool results. [M4]
- **On only with** provider, key, a monthly cap above zero, positive user limits,
  a model with a known price that belongs to that provider, and (for
  Anthropic) no `ANTHROPIC_CUSTOM_HEADERS`.
- Before each call the **worst case** is reserved under an advisory lock: input
  bounded by its byte count, plus all output tokens. Then it is settled from
  reported usage. Timeouts, dropped connections and 5xx keep the reservation;
  4xx and 529 release it (an assumption about billing, to confirm on the first
  real invoice). Integer micro-dollars.
- Per run: model calls (12; was 8 until the first live runs), tool calls (24), input size, output tokens, per-call
  and whole-run deadlines, 4 consecutive bad calls. Per user: runs and dollars
  per day, one active run. Global: dollars per calendar month (UTC).

### Runs, traces and privacy [C]

```text
agent_runs      request, reply, status, failure_code, proposal_id, model and
                prompt/tools/engine/schema versions, calls, tokens, cost, latency
tool_call_logs  run, order, tool, ok, error code, validated arguments, latency
llm_calls       cost ledger: reserved, final, tokens, outcome, latency, request id
```

Runs execute on a background thread; the browser polls and can cancel. A run
older than its deadline plus a minute is shown as interrupted. Application logs
carry ids, outcomes and numbers only. Request text and replies are stored in the
database (the user's data) and deleted with the room or account. Ledger rows stay,
with the user link removed. Routes: `GET /api/v1/assistant`, and under a project
`POST assistant-runs`, `GET .../{run}`, `POST .../{run}/cancel`.

### Safety
Defence against prompt injection is **structural**: the tools cannot save, delete
or reach another project, whatever the text says. The prompt also says that names
in room data are data, but nothing relies on that. Model text is shown as plain
text, marked as unverified, and is never used as a fit result.

### Evaluation [C]
`apps/api/evals`: 13 authored scenarios (moves, unit conversion, missing sizes,
locked items, things it must decline, a planted instruction) with rules checked in
code. Each has a hand-written reference that the real engine accepts. Reference
runs test the harness only. `--live` runs a real model under a cost ceiling and
writes a report. **No live run has happened.**

### Layout generation [M2]
`roomfit/layout/` is pure and needs no model. It arranges every unlocked piece
except rugs; locked items, rugs and obstacles stay put.

1. **Candidates:** each item against each wall with its back, left or right side
   to the wall (never its front), every 100 mm plus wall ends and the edges of
   doors and windows. Tables and chairs also get a 200 mm free grid; chairs are
   also tried pulled up to a placed desk or table.
2. **Static pruning:** a candidate must be inside the room, clear of fixed
   things, outside every door's swing (using the engine's own door check), have
   its own access space clear, and leave locked items' access possible.
3. **Search:** most constrained item first, chairs last. Each step rejects
   overlaps and access zones it blocks. After each large item, when walking
   routes are checked, the real engine checks the partial room: every check is
   monotonic, so an error then cannot be fixed later. A complete arrangement is
   kept only if the engine finds no error.
4. **Variety:** up to 12 seeded restarts share the node budget; positions used
   by earlier options are tried last. An option counts as new only if a large
   item changes wall or rotation, or moves more than 500 mm.
5. **Outcomes:** `found`; `proven_infeasible` only from necessary conditions
   (fixed things already break a rule, an item taller than the ceiling, an item
   that fits the room at no angle, or more floor needed than is free);
   `none_found` otherwise, always saying it is not a proof.
6. **Scores,** each shown on its own: largest clear wall-aligned rectangle of
   floor (100 mm grid), least spare access space (up to 1 m), desk to nearest
   window. Default order is clear floor; the user can reorder.

Defaults: 40,000 nodes (an engine call counts 25), 10 s wall-clock safety limit,
at most 20 pieces, 3 options. The same seed and node budget give the same result;
a run stopped by the time limit says so. CP-SAT was not needed: the benchmark
met its gates without it (plan D9).

`POST /api/v1/projects/{id}/layouts` returns options for the revision the user
is on and changes nothing; one search per user at a time. Choosing an option
creates an ordinary proposal from its `move_item` operations, so the server
re-applies and re-checks it, and apply, reject and undo work as for any other
suggestion.

## Furniture catalog and 3D [M3]

**Catalog as data.** `apps/api/roomfit/furniture/catalog.json` holds finishes
(id, name, material, colour) and families (id, name, kind, model `shape`,
category, styles, finishes, suggested access, size variants). It is validated
when it loads (unique ids, known finishes, every variant within item limits,
rugs flat) and served by `GET /api/v1/catalog`, which is public. Sizes are
typical, not products, so added pieces are `unconfirmed`. A deploy changes it;
there is no admin editor. Favourites are a table, `catalog_favourites (user_id
FK→users CASCADE, family_id, created_at)`, behind `GET/PUT/DELETE
/api/v1/catalog/favourites`. "Recent" is per browser (`localStorage`), a
convenience only. The older `GET /api/v1/furniture-templates` still answers
but the web app no longer uses it.

**Looks never touch fit.** An item's `appearance` names a family and a finish.
The engine never reads it (tested on all 30 benchmark rooms, dressed and
plain). Ids are checked for shape only, so a family removed from the catalog
later cannot make a saved room unreadable; it draws as a plain shape.

**Parametric models** (`apps/web/src/lib/three/model.ts`): each family's
`shape` builds boxes and cylinders from the item's own width, depth and height.
A test checks, for every shape at four very different sizes, that every part
stays inside the measured box and that together they reach all six faces, so a
model never looks bigger or smaller than what the engine checks. Parts carry a
tone (finish, darker, lighter, or a fixed material such as bedding or metal);
`materials.ts` turns tones into colour, roughness and metalness. A conflict
tints every part toward red; the plan adds hatching and the fit list words, so
colour is never the only signal.

**Thumbnails** are isometric SVG drawn from the same parts (`thumbnail.ts`), so
a catalog picture always matches what lands in the room, with no image files.
The plan fills furniture with its finish lifted toward paper; a test checks ink
labels stay at 4.5:1 on every finish.

**3D view:** warm hemisphere light plus one shadow-casting sun sized to the
room; oak floorboards drawn into a canvas once (no textures to download);
plaster walls that face inward so the near ones vanish; framed windows and door
leaves. Presets: Overview, From above, Eye level (from the front-left corner,
wider lens). Geometry is three shared unit shapes scaled per part, and
materials are shared by look, so 200 pieces do not mean thousands of
geometries. Only the selected item gets edge lines. Rendering is on demand
(no frames while nothing changes).

## Access, sharing with people and the admin view [PRD]

```text
project_members  project_id FK→projects CASCADE · user_id FK→users CASCADE · role viewer|editor
project_invites  id · project_id FK CASCADE · created_by · token_hash (sha256, unique) · role
                 expires_at (7 days) · used_by · used_at · revoked_at      (single use)
room_comments    id · project_id FK CASCADE · author_id FK SET NULL · body ≤1000 · resolved_at
error_events     id · occurred_at · method · route pattern · error type · code location
projects         + home (grouping label, owner only) · archived_at
users            + preferences jsonb {default_unit, reduce_motion}
scene_revisions.created_by, proposals.created_by: now SET NULL, so history outlives an editor
```

`repository.allowed(user, need)` is the one access rule: `own` (default),
`edit` (owner or editor), `view` (owner, editor or viewer). Every room query
states its level; a forgotten one is owner-only. Unexpected exceptions are
recorded by route pattern and RoomFit code location only, kept 30 days, and
shown in the admin view to accounts in `ROOMFIT_ADMIN_USER_IDS` (others get
404). Scenes gained optional `budget {currency, amount_cents}` and per-item
`shopping {to_buy, price_cents}`; the engine never reads them.

## Photos and background jobs [M6]

```text
photos  id uuid PK · project_id FK→projects CASCADE · owner_id FK→users CASCADE
        status processing|ready|failed · upload_bytes · width · height
        notes jsonb · colours jsonb · failure · created_at · processed_at
jobs    id uuid PK · kind · payload jsonb · status queued|running|done|failed
        attempts · max_attempts · run_after · locked_until · last_error
        created_at · finished_at          (no foreign keys: outlives what it cleans)
```

```text
browser ──POST raw file──► API: owner check, type by first bytes, ≤15 MB
                           store incoming/{id} ─► row "processing" + job, one commit
worker  ──claim (SKIP LOCKED, 5 min lease)──► decode, upright, pixels-only JPEG
                           store photos/{id}.jpg + thumbnail ─► row "ready"
                           delete incoming/{id}
browser ──GET …/image──► API: owner check, stream from storage
```

Storage keys follow from the photo id, so clean-up needs no row. Deleting a
photo, room or account adds a file-deletion job in the same transaction. The
S3 client (`roomfit/storage.py`) signs its own requests, takes its address and
keys explicitly, and uses path-style addresses. Retries double from 5 s up to
10 minutes; a job whose worker died on its last attempt is given up, not run
again.

## Furniture library [M7]

```text
library_items  id uuid PK · owner_id FK→users CASCADE · name · family_id · finish_id
               color (hex, nullable) · width_mm · depth_mm · height_mm
               dimension_source · created_at · updated_at
photos         + library_item_id FK→library_items CASCADE; project_id now nullable;
               CHECK exactly one of project_id, library_item_id
```

A saved piece is copied into a room as an ordinary item (kind from its family,
access from its family, `appearance {family_id, finish_id, color}`), so the
engine, proposals and history treat it like any other piece. `color` replaces
the finish's colour wherever the finish is looked up (`finishOf` in
`lib/catalog.ts`); the finish still decides the material. `accent_color`
replaces the darker "shade" parts (legs, plinths, frames) in 3D and
thumbnails. Duplicating a room copies its ready photos through a `copy_photo`
job, into new files.

## Sharing and printing [M5]

```text
share_links  id uuid PK · project_id FK→projects CASCADE · created_by FK→users CASCADE
             token_hash (sha256, unique) · revision (pinned) · created_at
             expires_at · revoked_at
```

Owners use `POST/GET /api/v1/projects/{id}/share-links` and
`DELETE …/share-links/{link_id}`; anyone uses `GET /api/v1/shared/{token}`.
Unknown, expired and revoked tokens get the same 404. The token is only ever
in the link: the database has its hash, the access log a redacted path, and
the web page sends no referrer. The shared page and the printable plan render
the same `RoomSheet` component, and the fit check is recomputed on every view
rather than stored.

**Landing sample:** `apps/web/src/features/landing/samples.json` is written by
`scripts/landing_samples.py` (hand-placed problem, generator options) and
checked against the engine by `tests/furniture/test_landing_samples.py`.

## 6. Geometry engine design

Pure functions: `validate_scene(SceneDocument) -> ValidationReport`.

### Model
- Room: simple orthogonal polygon with 4 (rectangle) or 6 (L-shape) vertices.
  Rejected: non-orthogonal or zero-length edges, redundant collinear vertices,
  self-intersection, sides under 300 mm or coordinates over 100 m.
- Openings: doors (hinged, sliding, open doorway) and windows on a wall. Rejected:
  off the wall, above the ceiling, overlapping, or sliding with no wall to slide on.
- Item: oriented rectangle from `elevation_mm` to `elevation_mm + height_mm`.
  Obstacles have the same geometry but cannot move. Multiples of 90° use exact
  trigonometry.
- Rugs (at most 50 mm thick, on the floor) are exempt from every collision check.

### Checks

| Code | Severity | Rule | Since |
| --- | --- | --- | --- |
| `item_overlap` | error | footprints and height ranges both intersect | A, heights B |
| `obstacle_overlap` | error | the same, with a fixed obstacle | B |
| `out_of_room` | error | footprint area outside the room | A |
| `exceeds_ceiling` | error | top above the ceiling | A |
| `door_swing_blocked` | error | something is in the swing or sliding track; reports the angle reached | B |
| `access_blocked` | error | no listed side of a requirement has its depth clear; reports free depth | B |
| `walkway_unreachable` | error | door too narrow, entrance blocked, doors not connected, or no route to an item's clear side | B |
| `opening_obstructed` | warning, advice | furniture within the window zone and above the sill | B |
| `tight_fit` | warning, unverifying | total spare room across an axis is below the fit margin | B |
| `dimensions_unconfirmed` | warning, unverifying | sizes the user has not confirmed | A |

### Status
`invalid` if any error. Otherwise `partially_verified` if any check did not run or
an unverifying warning exists. Otherwise `valid`. Reaching `valid` therefore needs
at least one door, a walkway width, a fit margin, the user's confirmation that all
doors, windows and obstacles are entered, and confirmed furniture sizes. Each
skipped check carries a reason.

### Modelling decisions
These are simplifications. They should be tested with real users.

| Topic | Model | Consequence |
| --- | --- | --- |
| Door leaf | A zero-thickness sector as wide as the opening | Handles and leaf thickness are ignored |
| Open door | Not an obstacle to walking | A route behind an open leaf counts |
| Sliding door | Only the strip the leaf slides along | Hardware beyond the strip is ignored |
| Walker | A disc as wide as the walkway; anything under 1.8 m blocks | A gap exactly that wide passes; 1 mm less does not |
| Reaching an item | The walker comes within one walkway width of a clear side and touches the open floor in front of it | Standing behind a thin partition does not count |
| Chairs | Collide physically, but never block access or walking | A chair drawn **under** a desk is still reported as an overlap |
| Furniture | Solid boxes | A drawer unit under a desk reads as an overlap |
| Access zones | May overlap each other | Two items can share the same free floor |
| Tight fit | Total spare room between walls and fixed obstacles, counting furniture as able to slide | A small gap beside open space is not flagged; tilted items are not evaluated |

**Tolerance:** touching is allowed. Overlap or protrusion counts when the shared
area exceeds 0.5 mm². With whole-millimetre sizes at multiples of 90°, any real
overlap is far above that. At other angles, a corner penetration under 0.5 mm² is
treated as contact. Door arcs are drawn with chords within 0.15 mm of the true arc.

Each issue carries a stable code, severity, the ids of items, obstacles and
openings, **region polygons** for highlighting, and a measured value. Output order
is deterministic. Reports carry `engine_version`.

### Scaling
Pairwise checks are O(n²) with a bounding-box rejection first, capped at 200 items
per scene. For layout search, add a spatial index and incremental validation.
