# Development phases, risks, and the first milestone

## 1. Phases

Gates, not dates. A phase is done when its exit criteria pass in CI.

| Phase | Delivers | Exit criteria |
| --- | --- | --- |
| **A – Geometry slice** (done) | Room, furniture, 2D editing, 3D view, basic collisions, save/reload | See §3 |
| **B – Fit engine** (done) | Doors, windows, obstacles, access zones, reachability, elevation, tight fit | 60+ golden scenes; zero known hard overlap labelled valid; `valid` becomes reachable |
| **E0 – Identity** (pulled forward; done against a local provider) | Real auth, ownership tests, account deletion | Cross-user access tests on every route |
| **C – Agentic editing** (built; awaiting a real-model run) | Operations, candidates, proposals, preview, apply, undo, traces, quotas | No path writes without approval; eval harness in CI |
| **D – Layout alternatives** | Search, job queue, comparison, infeasibility reporting | Two or more distinct options on feasible seeds; correct outcome on infeasible seeds |
| **E – Public beta** | Share links, project management, deployment, monitoring, backups, demo room | PRD §9 bar; restore drill done; privacy pages live |
| **F – P1** | Floor-plan import with calibration, collaboration | Driven by user evidence |

Reordering from the PRD: identity moves before the agent, because AI quotas, tool
authorisation, and traces all need a real user.

**Run alongside:** five user interviews during B. They should settle door and
clearance semantics before the agent depends on them.

**Spike before D (time-boxed):** wall-anchored backtracking versus CP-SAT on the
hero bedroom, measuring solution rate, latency, and diversity.

## 2. Technical risk assessment

Likelihood and impact: H, M, L.

| Risk | L | I | Mitigation |
| --- | --- | --- | --- |
| False "fits" result destroys trust | M | H | One engine; golden and property tests with an independent oracle; honest status; engine version on reports |
| Users measure wrong or incompletely | H | H | Unconfirmed-dimension labels, tight-fit margin, measurement checklist, visible limits |
| Layout search too slow or returns near-duplicates | M | H | Spike before D, wall anchoring, budgets, diversity filter, `none_found` outcome |
| LLM misreads intent or units | M | M | Strict schemas, unit-bearing field names, preview and diff, eval set |
| AI cost abuse on a public service | M | H | Quotas and a global cap before the first public model call; auth required |
| Cross-user data access | L | H | Ownership in every repository query, 404 on foreign ids, tests per route |
| 2D and 3D disagree | L | H | One store, shared footprint vectors, mapping tests |
| 3D performance on weak devices | M | M | Parametric geometry, render on demand, lazy load, 2D works without WebGL |
| Door and clearance semantics wrong for real homes | M | M | Interviews during B, configurable values, no regulatory claims |
| Scene schema evolution breaks saved rooms | M | H | `schema_version`, upgraders, fixtures of old documents kept in tests |
| Fast-moving frontend dependencies | M | M | Exact lockfile, TypeScript 5.9 pinned (type generator requires 5.x), React held within the 3D library's peer range |
| Canvas editing excludes keyboard and screen-reader users | M | M | Keyboard editing, numeric inspector as a full alternative, item list, text issue list |
| Scope exceeds capacity | H | M | Gates above; P1 stays closed until beta evidence |

### Dependencies and blockers ahead
- B: nothing external.
- Before deployment: choice of a hosted identity provider and its credentials.
- C: a model API key, a spending cap, and quota numbers.
- E: hosting account, domain, managed PostgreSQL, error-tracking account, privacy
  policy text, and a licence decision for any visual assets.

### Proposed deployment shape (Milestone E)
Next.js and the FastAPI container on managed hosting in one region, managed
PostgreSQL with point-in-time recovery, migrations as a release step, secrets in
the host's secret store, structured JSON logs with request ids, error tracking
with scrubbing, rate limits at the edge and per user in the API.
CI: lint, type check, unit, integration against PostgreSQL, contract drift,
build, end-to-end. Deploy only from a green main branch.

## 3. First milestone (A) in detail

### User story
I create a room from my measurements, add furniture with real dimensions, arrange
it in 2D, inspect it in 3D, see collisions, save, reload, and get exactly the same
room.

### In scope
- Rectangular and L-shaped rooms, with ceiling height.
- Generic templates (marked unconfirmed) and custom items.
- 2D: select, drag, rotate, numeric edit, duplicate, delete, snap to grid, walls,
  and item edges, wall and gap measurements, undo/redo, keyboard control.
- 3D view of the same scene with selection and conflict highlighting.
- Checks: item overlap, out of room, ceiling height, unconfirmed dimensions.
- Save with revision guard; reload; conflict message on stale save.
- Ownership-scoped data access behind a **development** user.

### Out of scope
Doors, windows, clearances, AI, real authentication, sharing, deployment.

### Safety interlock
There is no real authentication yet, so the API **refuses to start** when
`ROOMFIT_ENV=production`.

### Acceptance criteria and proof

| # | Criterion | Proof |
| --- | --- | --- |
| 1 | Invalid rooms are rejected with a reason | engine and API tests |
| 2 | Overlaps, protrusions, and ceiling violations are reported with ids and regions; touching is not an overlap | golden fixtures, property tests with an integer-arithmetic oracle |
| 3 | No scene is reported `valid` while checks are missing | engine test |
| 4 | 2D and 3D footprints equal the engine's | shared vectors in pytest and Vitest |
| 5 | A saved scene reloads identically | API test on PostgreSQL, Playwright |
| 6 | A stale save is rejected and nothing is overwritten | API test with concurrent writers |
| 7 | One user cannot read or write another's project | API test with two users |
| 8 | A drag is one undo step | store test |
| 9 | The whole flow works in a real browser | Playwright |
