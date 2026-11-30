# PRD review (v0.1)

The PRD's core rule is sound and this plan keeps it unchanged: **AI proposes, a
deterministic engine verifies, the user approves.** The items below are gaps or
problems that change the design. Each has a proposed resolution. The ones marked
**DECIDE** need a product-owner call; the stated default applies until then.

## 1. Correctness and trust problems

### 1.1 A failed search does not prove infeasibility
PRD §5 asks the product to "explicitly report infeasibility". A heuristic or
sampled layout search that finds nothing has proven nothing. Layout results need
three distinct outcomes:

| Outcome | Meaning | How it is established |
| --- | --- | --- |
| `found` | At least one candidate passed every hard check | Engine validation |
| `proven_infeasible` | No layout exists under the stated model | A necessary condition fails (item longer than every wall run, required areas exceed floor area, taller than ceiling), or an exhaustive solver reports UNSAT **for a stated grid and rotation set** |
| `none_found` | The search gave up | Time or node budget exhausted |

The UI must never word `none_found` as "this cannot fit".

### 1.2 Status vocabulary is inconsistent
The PRD uses `valid / unknown / invalid` (§4) and `partially_verified` (§7). One
definition:

- `invalid` – at least one hard check failed.
- `partially_verified` – no failures among the checks that ran, but a required
  check did not run, or an input is unconfirmed.
- `valid` – every required check ran on confirmed inputs and passed.
- `unknown` – the engine could not evaluate the scene.

Every report lists `checks_performed` and `checks_not_performed`. Until door and
clearance checks exist (Milestone B), **no scene can be `valid`**.

### 1.3 Measurement error is not modelled
Tape measurements are commonly off by several millimetres and walls are rarely
square. A layout that "fits" with 2 mm to spare is not actionable. Resolution
(Milestone B): a configurable fit margin (default 10 mm); gaps below it raise a
`tight_fit` warning. This never relaxes a hard overlap.

### 1.4 Template dimensions can look verified
"Predefined furniture" has dimensions that are not the user's furniture.
Resolution (implemented in Milestone A): each item carries `dimension_source`
(`unconfirmed` | `user_confirmed`). Unconfirmed dimensions prevent a `valid`
status and are visibly labelled.

## 2. Missing geometry requirements

| Gap | Why it matters | Resolution |
| --- | --- | --- |
| Door model | Swing checks need hinge side, swing direction, leaf width, max angle, and door type (hinged, sliding, pocket) | Milestone B; hinged and sliding only in P0 |
| Access-zone semantics | Which faces need access, how deep, and may two zones overlap? | Zones are per-face; zones **may** overlap each other (shared walking space) but not solid items |
| Reachability | A zone can be clear yet unreachable. "Passage bottlenecks" (§2) has no algorithm behind it | Inflate obstacles by half the walkway width and flood-fill from the door |
| Moving envelopes | Wardrobe doors, drawers, a desk chair, a sofa bed | Modelled as named zones on the item |
| Vertical dimension | Desks under windows, wall shelves, rugs, loft beds | `elevation_mm` and a collision layer (Milestone B). Milestone A treats every item as solid and floor-standing |
| Fixed obstacles | Radiators, columns, AC units, built-ins. Common in real rooms and absent from the entity list | `Obstacle` entity (Milestone B) |
| Non-rectangular furniture | L-shaped desks and corner sofas | Footprint becomes a list of rectangles (later schema version) |
| Delivery path | An item that fits the room may not fit through the door | Out of scope; state it in the report |

## 3. Missing product and platform requirements

- **Auth provider** is not chosen. **DECIDE.** Default: a managed OIDC provider,
  so the product never stores passwords. The API verifies tokens itself.
- **Share links** need: random tokens stored hashed, expiry, revocation, a frozen
  revision versus live view choice, and no owner personal data in the view.
- **Privacy** for a public service with Israeli and possibly EU users: privacy
  policy, retention periods, export, hard deletion including backups' expiry.
- **AI budget** has no numbers. **DECIDE** per-user daily quota and a global
  monthly cost cap before any model call ships.
- **Prompt injection:** item and project names are user text that reaches the
  model. In shared projects, one user's text reaches another user's agent.
- **Undo across sessions:** in-editor undo differs from restoring a saved
  revision. Both are needed and the UI must not conflate them.
- **"Distinct options"** (AI-02) is undefined. Proposed: at least one major item
  differs by wall assignment or rotation, or moves more than 500 mm.
- **Non-functional targets** are absent: supported browsers, validation latency,
  uptime, backup/restore objectives. Proposed: validation p95 under 150 ms at 50
  items; daily backups with a tested restore before public beta.

## 4. Scope risks

- P0 is large for a first public beta (14 requirements, 12 screens). Admin and AI
  quality screens (screen 12) can be logs and a script until there are users.
- Hebrew RTL is "room for" in §1. Do the cheap part now (logical CSS properties,
  no hard-coded left/right in layout) and defer translation. The plan canvas must
  **not** mirror under RTL: a mirrored floor plan is a wrong floor plan.
- 3D direct manipulation doubles the interaction surface. Keep 3D as inspect and
  select; edit in 2D until users ask for more.

## 5. Product improvements worth considering

1. **"What's the largest that fits?"** For one new item and one wall, compute the
   maximum width. This serves the shopper segment, needs no AI, and is exact.
2. **Measurement checklist** that asks only for the dimensions a pending check
   needs, such as door hinge side.
3. **Explain with numbers:** every warning states the measured value and the
   shortfall ("walkway 48 cm, you asked for 60 cm").
4. **Doorway delivery check** later: item cross-section against door width, with
   clear caveats about tilting.
5. **No-account demo** that lives only in the browser, converted to a project at
   signup.
