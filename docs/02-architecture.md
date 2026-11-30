# Architecture

Status key used in this document: **[A]**, **[B]** and **[E0]** mark what
exists as of those milestones. Everything else is design, not code. Current verified state: [04-milestone-status.md](04-milestone-status.md).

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
        db/              SQLAlchemy models, session, repository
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
  FurnitureLibrary    templates + custom item
  Workspace
    PlanView2D        pointer + keyboard editing, snapping, dimensions, conflicts
    RoomView3D        orbit, select, conflict highlighting (lazy-loaded)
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
| C | `agent_runs` (model, prompt, tool and schema versions, tokens, cost, status), `tool_call_logs` (typed args, result code, latency), `proposals` (base_revision, operations jsonb, report, engine_version, state, applied_revision, idempotency_key unique), `audit_events` |
| D | `layout_runs` (outcome, search budget, constraints), `layout_candidates`, `evaluation_cases`, `evaluation_results` |
| E | `project_members`, `share_links` (token_hash, revision pin, expires_at, revoked_at), `usage_counters` |
| F | `assets` (owner, storage key, checksum, license, delete_after) |

`Room`, `Wall`, `Opening`, and `FurnitureItem` stay **inside** the scene document
rather than as tables, so a revision is always self-consistent. Walls are derived
from the room polygon; openings reference a wall by edge index plus offset.

### Scene document, schema version 2 [B]

```json
{
  "schema_version": 2,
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
    "access": [{"faces": ["left","right"], "depth_mm": 600}]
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

**Upgrades:** stored revisions are never rewritten. Version 1 documents are
upgraded each time they are read, and the upgrade invents nothing: no openings,
no obstacles, no access settings, and features unconfirmed. A schema change needs
a new version and a tested upgrader.

## 5. AI agent architecture (Milestones C and D, not built)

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

### Operations, not documents
Tools emit a small closed set of operations: `move_item`, `add_item`,
`remove_item`, `set_dimensions`, `set_material`. A proposal is an operation list,
which makes diffs, audit, and replay straightforward.

### Tools

| Tool | Effect | Guards |
| --- | --- | --- |
| `get_room_scene` | read | project bound from the session |
| `get_furniture_spec` | read | |
| `move_furniture` | candidate only | item exists, ranges, locked items |
| `add_furniture` | candidate only | item cap; marked unconfirmed |
| `set_furniture_dimensions` | candidate only | stays unconfirmed until the user confirms |
| `set_surface_material` | candidate only | material allowlist |
| `generate_layout_candidates` | job | search budget, quota |
| `validate_scene` | read | |
| `compare_scene_revisions` | read | |
| `apply_scene_proposal` | **not exposed to the model** | user HTTP action only |

Two deliberate changes from the PRD's table: `apply_scene_proposal` is a user
action, not a model tool, so approval cannot be talked around; and `project_id` is
injected by the server, so the model cannot name another user's project.

### Safety, tracing, evaluation
- Strict JSON schema per tool; structured errors the model can recover from.
- Per-run limits: tool calls, wall time, tokens. Cancellation is honoured between
  steps.
- User text (names, notes) is passed as data and cannot grant permissions; the
  tool layer enforces authorisation regardless of what the model asks.
- Traces record versions, tool arguments, result codes, tokens, latency. No home
  photos or account details go to third-party tracing.
- Evals: authored tasks with **invariants** checked in code (expected items
  touched, units correct, no apply, engine status, no invented success). CI runs
  recorded-response tests on every change; live-model evals run on demand and
  before release, with cost and pass-rate tracked per version.
- Model provider sits behind a small adapter. Model choice is made in Milestone C
  against the eval set. Nothing in Milestone A calls a model, and the UI contains
  no AI controls.

### Layout generation (Milestone D)
The model turns language into constraints and preferences. A deterministic search
produces positions: wall-anchored candidate positions per item, backtracking with
pruning on hard constraints, then scoring on soft objectives with a diversity
filter. Benchmark against CP-SAT on the golden scenes. Seeded, so runs replay.
Results use the `found / proven_infeasible / none_found` outcomes from the
[PRD review](01-prd-review.md).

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
