# Product evolution: audit, architecture, design and roadmap

Written 2026-11-30 against commit `53af342`. Every audit statement below was
checked in the code or in CI that day. Nothing in sections 4–9 is built unless
section 1 says so.

> **Progress:** Milestones 1 (design foundation and studio essentials) and 2
> (layout generator and comparison) are committed. Milestone 3 (catalog and 3D
> quality) and Milestone 5 (landing page, sharing, printable plan) are built
> and tested locally, not yet committed. Milestone 4 (real-model check with
> GPT-6 Luna, and the assistant using the layout generator) is done locally.
> Every PRD P0 requirement and the free P1 items (clearance map, shopping list
> and budget, collaboration with invitations and comments, homes, preferences)
> are built; see 04. Milestone 6 part 1 (private photo storage, durable jobs,
> rooms started from photos, no inference), Milestone 7 (furniture library
> coloured from photos) and Milestone 8's local parts (rate limits,
> Content-Security-Policy, a restore drill) are built; its hosted parts wait on hosting decisions. Reports are in
> [04-milestone-status.md](04-milestone-status.md). The audit below describes the
> code *before* Milestone 1; in particular, revision history and restore, room
> measurement editing, plan pan and zoom, and rename, duplicate and delete now
> exist.

## 1. Current state (Deliverable A)

**Repository:** three feature commits on `main`, no uncommitted work. GitHub CI
(backend, web, end to end) passed on all three, most recently `53af342`. Local
test counts on the same code: 517 backend, 135 web unit, 34 end to end.

### Feature inventory

Status key: **V** implemented and verified by automated tests · **T** implemented
but insufficiently tested · **P** partial · **S** simulated (stub only) ·
**M** missing · **B** blocked on an external service or decision.

| Feature | Status | Implementation | Important limitations | Recommended improvement | Priority |
| --- | --- | --- | --- | --- | --- |
| Rect and L-shaped room creation | V | `RoomForm`, `room_shape_problem` | No editing after creation; no other shapes | Edit measurements (keep shape) | High |
| Doors, windows, fixed obstacles | V | `OpeningsEditor`, `ObstaclesEditor`, schema 2 | Forms only, not draggable; obstacles not rotatable in UI | Drag on plan; rotation | Medium |
| Deterministic fit engine | V | `geometry/` (Shapely), 91 golden scenes, oracles, mutation checks | Solid boxes (drawers under desk overlap); simplified door/walker models; never tested on real homes | User testing; per-item "open below" zones | High |
| 2D editor | V | `PlanView`: drag, snap, rotate, keyboard, gaps, undo/redo | No context menu, no multi-select, no pan/zoom of plan | Pan/zoom, context menu | Medium |
| 3D view | T | R3F + OrbitControls; parametric boxes; same scene state | Grey boxes; no textures, shadows, materials; no in-3D moving; no camera presets; performance not measured | Materials, lighting, camera presets, measured budgets | High |
| 2D/3D consistency | V | One store; shared footprint and opening vectors with the engine | — | Keep the contract tests as the 3D layer grows | — |
| Save, reload, concurrency | V | Append-only revisions, revision guard, retry-safe | — | — | — |
| Revision history and restore | M | Revisions are stored | No API or UI to list or restore | Build (cheap, data already exists) | High |
| Locked items | V | Schema 3 `locked`; enforced in operations | Only enforced for suggestions (intended) | — | — |
| Proposals: preview, apply, reject, undo | V | `db/proposals.py`, review UI; 15 safeguards mutation-tested | No side-by-side comparison; no editing a proposal | Comparison screen (Milestone D) | High |
| Auth (OIDC), sessions, deletion | V | Dex locally; 22 protections mutation-tested | **No hosted provider connected**; no rate limits | Choose provider before any deployment | Blocked |
| Assistant (agent loop, tools, quotas, traces) | S | Real SDK against a local stub; off by default | **Never called a real model.** Quality, cost, latency unknown | C-6 with approval | High |
| Assistant evaluation harness | S | 13 scenarios with code-checked rules | Reference runs test the harness only | Live run with approval; more scenarios | High |
| Layout generator, alternatives | M | — | — | Milestone D (no paid services needed) | **Highest** |
| Furniture catalog | P | 10 generic templates, parametric boxes | No search, filters, styles, materials, thumbnails, favourites | Parametric families with variants | High |
| Materials and styles | M | — | — | Material palette in scene schema | Medium |
| Landing page | M | Home page is the room form | — | Build | Medium |
| Project dashboard | P | Plain list | No thumbnails, status, rename, delete, duplicate | Preview cards from plan SVG | Medium |
| Photo-to-room | M | — | Hard problem (see §5) | Assisted v1 only | Later |
| Furniture from photo | M | — | Hard problem (see §5) | Parametric proxy v1 | Later |
| Uploads and file storage | M | — | Needed by both photo features | Object storage + validation | Later |
| Durable background jobs | P | In-process thread pool for assistant runs | Lost on restart (detected as "interrupted") | Postgres job table when CV arrives | Later |
| Sharing and export | M | — | — | Read-only link + printable plan first | Low |
| Deployment, monitoring, rate limits | M | Production settings guard only | — | Phase 5 | Later |
| Mobile | P | No sideways scroll at 375 px | Editing is not designed for touch | View, chat, simple edits only | Low |

### Technical assessment

**Preserve:** the one-engine rule and its test discipline (golden scenes,
independent oracles, mutation checks); a single scene store rendered by 2D and
3D; generated API types with drift checks; furniture-only operations, locked
items and server-side apply; owner-scoped queries; explicit model credentials and
pre-reserved costs.

**Problems to fix:**
- `Studio.tsx` (531 lines) holds editing, preview, saving and assistant state.
  It needs splitting before more features land on it.
- The catalog lives in Python code; it needs to become data with metadata.
- No pan or zoom on the plan; large rooms get small.
- No rate limiting anywhere; no Content-Security-Policy header. (Both added in
  Milestone 8 part 1.)
- The in-process run executor is fine for the assistant but not for minutes-long
  CV jobs.
- 200 crowded items take about 0.4 s to validate (measured); fine for editing, too
  slow for a layout search that validates thousands of candidates. The search
  needs cheap rectangle pruning, with the engine as final judge.
- 3D performance has never been measured.

**Usability problems:** the home page is a form, not a welcome. The studio has
three dense columns with no hierarchy between editing and reading. The
assistant, suggestions, fit check and inspector all compete in the right panel.
The 3D view looks like grey boxes, which undersells the product.

**Overly complex for current value:** nothing major. Watch the assistant: much
of its value depends on the layout generator, which does not exist yet.

## 2. Challenges to the brief

Each is a recommendation; the final call is yours.

1. **Photo-to-room as the flagship is premature.** Metric room reconstruction
   from a few uncalibrated phone photos is unreliable even with good research
   models, and needs GPUs to run locally. A first version that *looks*
   impressive but gets walls 20 cm wrong would undermine the product's main
   promise (trustworthy fit). Recommended instead:
   - **v1, photo-assisted builder:** photos sit beside the manual builder as a
     reference. An optional vision model proposes a draft (shape, which wall has
     a door or window) that is **always labelled estimated** and must be
     calibrated with at least one measured length before it counts.
   - **Better metric path:** import scans from phone depth-sensor apps (Apple
     RoomPlan exports real dimensions on iPhones with LiDAR). That is measured,
     not inferred. Worth a feasibility spike.
   - Full multi-view reconstruction stays a research track.
2. **Image-to-3D furniture:** current image-to-3D services produce meshes of
   uneven quality, cost money per model, and cannot know hidden sides. Recommended
   v1: pick a category, enter real dimensions, get a **parametric model** of that
   family, coloured from the photo (colours extracted locally), with the photo
   kept as a reference. Paid mesh generation is an optional later upgrade, with
   your approval.
3. **The layout generator matters more than either photo feature.** It is the
   point of "design this room for me", needs no paid service, and is testable
   with the existing engine. It should come before photo work.
4. **Sign-in screens:** with OpenID Connect, the provider shows the password
   form. RoomFit can style its own sign-in page and the provider's theme (Dex
   and most hosted providers allow some theming), not the form itself.
5. **A 3D hero on the landing page** must not hurt load time. Show a static
   image first; load the interactive room when it is on screen and the device
   can handle it.
6. **"Sims-like" catalog:** a few well-made parametric families with size and
   style variants will look and work better than hundreds of mismatched
   downloaded models. Downloaded assets need licence checks per item.
7. **Palette contrast:** Muted Olive `#7D8B70` (about 3.2:1) and Natural Wood
   `#A17C57` (about 3.4:1) on Warm Ivory fail WCAG AA for normal text (4.5:1).
   They work for large text, fills and decoration; text versions must be darker.
   Olive also sits close to "success" green, so success needs its own colour plus
   an icon.

## 3. Recommended architecture (Deliverable B)

```text
Next.js web ── one scene store ──┬── 2D plan (SVG)
                                 ├── 3D studio (R3F; visual meshes)
                                 └── layout comparison (several 3D previews)
        │ /api (same origin)
FastAPI ─┬── geometry engine (authority for all physical claims)
         ├── layout generator: candidate positions → pruned search → engine → rank
         ├── assistant: model → typed tools → (layout generator | edits) → proposal
         ├── proposals: preview → apply on approval → undo   (unchanged)
         ├── catalog service: families, variants, materials (data, versioned)
         ├── assets: upload validation → object storage (signed URLs)
         └── jobs: Postgres job table + worker process (CV, imports)
PostgreSQL: users, projects, revisions, proposals, runs, ledger, catalog, assets, jobs
Object storage: room photos, product photos, generated thumbnails (private)
```

Key decisions:

| Decision | Why |
| --- | --- |
| Visual mesh and collision box stay separate; the engine only sees the box | A detailed model must never change a fit result |
| The layout generator is deterministic and used by the assistant as a tool | The model chooses goals; search and engine choose positions |
| Jobs in PostgreSQL (`SELECT … FOR UPDATE SKIP LOCKED`) with a separate worker, before any Redis | Durable, cancellable, no new infrastructure |
| S3-compatible storage (MinIO locally) | Same code locally and hosted; signed, private URLs |
| Uploaded photos: strip EXIF and location on receipt; size, type and dimension limits; retention period; deleted with account | Home photos are sensitive |
| Measurement provenance per length: `measured`, `entered`, `estimated` | Estimated geometry can never yield `valid` |
| Catalog as versioned data, not code | Search, filters and growth without deploys |

## 4. Stone & Wood design system (Deliverable D, outline)

**Colour tokens** (text values meet 4.5:1 on Ivory or Sheet; to be checked
with a contrast tool when implemented):

| Token | Value | Use |
| --- | --- | --- |
| ivory | `#F5F1E9` | page background |
| sheet | `#FCFAF5` | panels, cards, plan paper |
| sandstone | `#D9CCBB` | borders, dividers, quiet fills |
| wood | `#A17C57` | accents, illustrations, large text only |
| wood-ink | `#7A5A3A` | wood-coloured text and links |
| charcoal | `#303532` | text, primary buttons |
| muted | `#5E625C` | secondary text |
| olive | `#7D8B70` | selection fills, tags, large text only |
| olive-ink | `#55634A` | olive text, focus rings |
| conflict | `#A3361F` | collisions and errors, always with ✕ |
| caution | `#8A5A00` | unverified or tight, always with ! |
| valid | `#2E6B45` | passed checks, always with ✓ |

**Type:** an editorial serif only for marketing headlines (for example
Fraunces); a neutral sans for the interface (keep Instrument Sans); tabular
figures for all measurements. Scale 12/14/16/20/28/44/64.

**Surfaces:** flat paper panels, 1 px sandstone borders, one soft shadow level
for floating elements only. Radius 6 px for controls, 12 px for cards.

**3D language:** warm daylight with a soft environment map; light oak floor;
plaster walls; contact shadows; muted, textile-like furniture materials.
Selection is an olive outline. Conflicts are a red tint plus a 2D hatch, never
colour alone.

**Motion:** 150–250 ms interface transitions; 600–900 ms layout morphs and camera
moves; nothing animates while dragging. `prefers-reduced-motion` switches to
fades and instant moves. Animations never show a scene that is not the
validated one.

**Responsive:** desktop is the full studio. Tablet: plan or 3D full width with a
bottom sheet. Mobile: browse, view, ask, review, apply and simple moves only.
This is stated in the product, not implied.

## 5. AI and computer-vision strategy (Deliverable E)

| Task | Approach | Runs locally? |
| --- | --- | --- |
| Physical validity | Deterministic engine | Yes |
| Candidate layouts | Search: wall-anchored positions, backtracking, beam search | Yes |
| Ranking | Measured scores (narrowest walkway, free floor rectangle, access depth, desk-to-window distance, storage reach), shown separately | Yes |
| Diversity | Distinct wall assignment or rotation for major items | Yes |
| Understanding requests, choosing goals, explaining | LLM with typed tools (exists, unverified) | No, paid |
| Style suggestions (materials, colours) | LLM proposes from a closed palette; no geometry | No, paid |
| Photo quality checks, EXIF removal, dominant colours | Local image processing | Yes |
| Door/window/shape draft from photos | Vision-capable LLM, labelled estimated | No, paid |
| Metric room geometry | User measurement, or phone depth-scan import | Yes |
| Furniture 3D | Parametric families; paid image-to-3D only as an option | Yes / optional paid |

**Preventing invalid geometry:** the model never writes coordinates to a room.
It calls tools, the engine checks, and the user approves. Estimated lengths block
`valid`.

**Quality measurement:** the existing harness, extended with layout metrics:
valid-placement rate (target 100% of returned layouts), success rate on feasible
fixtures, diversity, runtime, and correct infeasibility labels. Stub and live
results are reported separately and labelled.

**Costs:** layout generation is free. The assistant is estimated at
$0.10–0.28 per request on Opus 5.5 (unmeasured). A vision draft of a room would be
one extra call per photo set. Real figures come from C-6.

## 6. Screens (Deliverable C, outline)

| # | Screen | Objective · primary action | Notes |
| --- | --- | --- | --- |
| 1 | Landing | Understand the value · "Plan your room" | Static hero image, then an interactive sample room: rotate, switch two sample layouts, see a fit warning appear and resolve. Sections: how it works, layouts, catalog, fit checks, honest "what we measure" |
| 2 | Sign in | Get in quickly · "Continue" | RoomFit page with a room illustration, then the provider's themed form |
| 3 | Dashboard | Resume work · "New room" | Cards with plan thumbnail, name, edited time, fit and measurement status; rename, duplicate, delete |
| 4 | New room | Choose a path · "Build from measurements" | Photo-assisted path marked "beta, needs measurements" |
| 5 | Photo-assisted | Get a draft · "Use this draft" | Upload with guidance, estimated draft side by side with photos, required calibration step |
| 6 | Manual builder | Exact room · "Create room" | Shape, measurements, openings, live 2D and 3D preview |
| 7 | Studio | Arrange and check | Left: catalog. Centre: resizable plan and 3D, camera presets. Right: tabs for Inspect, Fit, Assistant, History. One panel at a time |
| 8 | Catalog | Find and place · drag into room | Search, category, size range, style, favourites, recent; thumbnails rendered from the same parametric models |
| 9 | Furniture from photo | Add a real product · "Save to my library" | Category, real dimensions required, parametric preview coloured from photo |
| 10 | Assistant | Describe goals · "Ask" | Conversation, visible steps, results as proposals; never a fit claim in prose |
| 11 | Layout comparison | Choose · "Apply this layout" | Three named options, synchronised previews, measured strengths and tradeoffs, morph into the room on apply |
| 12 | Fit inspector | Fix problems | Grouped issues, click to frame in 2D and 3D, suggested fixes as proposals |
| 13 | History | Go back safely · "Restore as new version" | Timeline with thumbnails and source (you, suggestion, restore) |
| 14 | Library | Reuse items | Imported and favourite items |
| 15 | Settings | Control data | Units, account, data export, deletion, assistant consent |
| 16 | Share and export | Show someone | Read-only link and printable dimensioned plan with furniture list first; images later |

## 7. Roadmap (Deliverable F)

Estimates are focused working days for one developer: planning guesses, not
measurements.

| # | Milestone | User value | Depends on | Difficulty | Main risk | Done when | Est. |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Design foundation + studio essentials** | Looks like a product; can go back in time; can fix a mistyped wall | — | Medium | Redesign breaks tests | Tokens and components in use; dashboard cards; studio split into panels with plan pan/zoom; history list and restore; room measurement editing; all existing tests pass | 8–12 |
| 2 | **Layout generator + comparison** (D) | "Show me three layouts" without AI | 1 | High | Search too slow or repetitive | Benchmark gates from plan 05 met; every returned layout passes the engine; comparison screen; apply through proposals | 9–13 |
| 3 | **Catalog v1 + 3D quality** | Furnish a whole room; it looks good | 1 | Medium | Performance on weak devices | 12+ parametric families with variants and materials; search and filters; lighting and shadows; measured frame times and load sizes | 8–12 |
| 4 | **Real-model verification + assistant on top of the generator** (C-6) | Natural-language design | 2, **your approval** | Medium | Quality or cost disappoints | Live evaluation report with pass rates and measured costs; assistant can ask the generator for options | 3–5 |
| 5 | **Landing page, sharing and export** | Can show and share it | 1, 3 | Medium | Heavy hero | Lighthouse-measured landing; read-only links; printable plan | 5–7 |
| 6 | **Uploads, jobs, photo-assisted room v1** | Start from photos, honestly | storage decision | High | Users expect magic | Private storage, EXIF stripped, durable jobs; estimated draft that cannot reach `valid` until calibrated | 8–12 |
| 7 | **Furniture from photo v1** | Add real products | 3, 6 | Medium | Proxy looks too generic | Category + dimensions + colours → saved library item | 4–6 |
| 8 | **Production readiness** | Others can use it | hosted auth, hosting | Medium | Cost and abuse | Rate limits, CSP, monitoring, backups, privacy pages, security review | 6–9 |

## 8. First implementation slice (Deliverable G)

**Milestone 1, in three reviewable parts:**

1. **Design tokens and shared components.** `apps/web/src/app/globals.css`,
   `layout.tsx` (fonts), new `components/` (Button, Panel, Tabs, Dialog,
   StatusBadge, EmptyState). Retheme `HomePage`, `AccountPage` and studio panels.
2. **Studio restructure.** Split `features/studio/Studio.tsx` into a layout shell,
   a right-panel tab set (Inspect, Fit, Assistant, History) and hooks for saving
   and preview. Add pan and zoom to `PlanView.tsx`, and a resizable divider.
3. **History and room editing.** Backend: `GET /projects/{id}/revisions`,
   `POST /projects/{id}/restore` (new revision, revision guard), room-edit
   validation in `geometry/models.py`. Frontend: History tab, and room
   measurement editing on the Room tab per plan 05 (R-1). Dashboard cards with
   plan thumbnails, rename and delete.

No new paid services, no new infrastructure. New dependency: possibly one
font. Acceptance: all current tests pass, plus new tests for restore guards,
room edits that leave openings off their wall, and token contrast.

## 9. Decisions needing your approval

| # | Decision | Recommendation |
| --- | --- | --- |
| 1 | Roadmap order, in particular **layout generator before photo features** | Approve as above |
| 2 | Photo-to-room v1 as **photo-assisted with required calibration**, plus a phone depth-scan import spike, instead of automatic reconstruction | Approve |
| 3 | Furniture-from-photo v1 as **parametric proxies**; paid image-to-3D only later, separately approved | Approve |
| 4 | Palette adjustment for contrast (darker text variants; separate success colour) | Approve |
| 5 | Real-model verification (C-6): key, test budget (suggest $3), model | When convenient; Milestone 4 needs it |
| 6 | Storage for uploads: S3-compatible, MinIO locally | Decide before Milestone 6 |
| 7 | Hosted sign-in provider | Decide before any deployment |
| 8 | Downloaded 3D assets (only with per-item licence records) versus parametric only | Parametric only for now |
