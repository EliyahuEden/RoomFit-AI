# Milestone status

## Transformation M7: production quality (2026-12-03)

**Result: dependencies audited and patched, keyboard paths for room editing,
an automated accessibility check on the main screens, paid-service spend in
the admin view, old jobs cleaned up, deployment docs current. Nothing has been
deployed, bought or called.**

### Built and changed

| Area | What changed |
| --- | --- |
| Security | Reviewed every route added in M5 and M6 (surfaces, photo walls, room suggestion, 3D models): each checks sign-in, Origin and room access, looks files up by room as well as id, and serves only files the server made or checked. No new problems found. **Pillow 12.3.0 had 42 known vulnerabilities** (all fixed in 13.0.0); Pillow decodes every uploaded photo, so it is now 13.0.0. CI now audits the pinned Python packages (`pip-audit`) and the shipped npm packages (`npm audit --omit=dev`) on every push |
| Accessibility | New `e2e/accessibility.spec.ts` runs axe-core (WCAG 2.1 A and AA rules) on the rooms list, new room, room builder, studio, studio room panel, account and privacy pages, and fails on serious or critical problems. It found that furniture on the plan had a name that didn't contain its visible text (fixed). The room builder's walls and corners were marked as buttons but couldn't be reached by keyboard: now Tab moves between them, arrows move a wall or corner, Enter types a wall's length (or places a niche), + adds a corner, Delete removes one. Listed on the shortcut sheet (?) and announced to screen readers |
| Performance | three.js (about 1 MB, 263 KB compressed) loads only where a 3D view opens. The library page loaded it through the model-fitting maths; that maths now lives in `lib/three/fit.ts`, without three. The 3D load measurement was counting cached files as 0 bytes; it now measures in a fresh browser context |
| Admin view | New "Paid services" table: 3D models from photos and rooms suggested from photos, each with its provider (off, free test or paid), uses and spend this month, monthly cap and per-account limit. New counts: 3D models and surface textures |
| Background jobs | Retries, leases and give-up handlers were already in place. New: finished jobs are deleted after 30 days and failed ones after 90, at worker start and hourly |
| Deployment | `render.yaml` sets both paid generation services to `disabled` explicitly. `docs/07-deployment.md` gains the paid services and their settings, background jobs and dependency audits |

### Verified

- Backend: 1050 tests passed. New tests: the paid-service rows in the admin
  overview, and job pruning. ruff, ruff format and mypy are clean.
- Web: 426 unit tests passed (new: the admin dashboard's paid-service
  table, rendered to HTML). tsc and eslint are clean.
- End-to-end, production build in Edge: 86 passed, 2 skipped (RF_PERF). New: the accessibility
  check on eight pages, and editing walls by keyboard alone.
- Dependency audits: `pip-audit` finds no known vulnerabilities after the
  Pillow update; `npm audit --omit=dev` finds none.
- 3D performance (RF_PERF, production build, Edge, this machine):

| Pieces | CPU | p50 | p95 | worst |
| --- | --- | --- | --- | --- |
| 20 | normal | 6.5 ms | 6.6 ms | 10.1 ms |
| 60 | normal | 6.5 ms | 6.6 ms | 7.1 ms |
| 200 | normal | 6.5 ms | 6.6 ms | 7.7 ms |
| 20 | 4× slower | 6.5 ms | 6.6 ms | 13.1 ms |
| 60 | 4× slower | 6.5 ms | 13.0 ms | 19.6 ms |
| 200 | 4× slower | 6.6 ms | 26.1 ms | 52.1 ms |

  The display refreshes every 6.5 ms here. Budget: p95 under 16.7 ms (60
  frames a second) for rooms up to 60 pieces on a 4× slower CPU, which holds.
  Cold studio load: 500 KB of compressed JavaScript, 263 KB of it 3D. Landing
  page: first paint 88 ms (180 ms on a 4× slower CPU), layout shift 0.061.

### Limits

- **Furniture is not instanced.** Each piece has its own meshes. The budget
  holds for realistic rooms; 200 pieces on a slow CPU drops to about 38 frames
  a second at p95. Instancing would matter for showrooms, not rooms.
- **No real touch device or weak GPU measured.** The figures are from a fast
  desktop with CPU slowdown emulated; the GPU is not slowed.
- **The accessibility check is automated.** It covers what axe's rules can
  see. No screen reader user has tested RoomFit, and the 3D view's gizmo
  has no keyboard path of its own (the plan and inspector do the same job).
- **Rate limits are off in the end-to-end run** (from M6), and stay on
  everywhere else.

## Transformation M6: rooms from photos (2026-12-03)

**Result: photos now help build the room for free. They are checked for
blur and for which walls they cover, shown beside the room builder, and used
for wall and floor colours and for straightened floor and wall textures in 3D.
Every room says how its size was obtained: estimated, scaled from one wall, or
measured. A paid AI suggestion of the whole room is built but switched off.
Nothing has been bought or called.** Method comparison and design:
[docs/10-photo-to-room.md](10-photo-to-room.md).

### Built

| Area | What works |
| --- | --- |
| Room status | `room.geometry_status` (optional, within schema 3): `estimated`, `calibrated` or `measured`. It must agree with `size_estimated`, so older rooms keep working. The engine warns on every check until the room is measured; a calibrated room gets its own warning. Shown on the room panel, as a badge in the studio toolbar and on the projects list |
| Scale from one wall | Measure any one wall with a tape and the whole room scales with it: corners, doors and windows, and where furniture and obstacles stand (their sizes stay). Refused beyond four times larger or smaller. One undo step. Only the user can mark a room measured |
| Photo checks | Blur is measured from edge strength, and plain, featureless photos are not flagged. Each photo can be tagged with the walls it shows; the panel names walls that no photo covers yet |
| Tracing | The room builder shows the room's photos beside it while you edit walls |
| Colours | Walls and floor take a colour from the photo palette, from a point picked in a photo (9 × 9 average), or from a colour picker |
| Textures | Mark a patch of floor or wall in a photo with four corners and give its real size. The server straightens it (perspective transform), blends the edges so it repeats without a seam, and stores it privately (migration 0016, `room_surfaces`, at most 12 per room). 3D tiles it at its real size; the average colour is kept as a fallback. Pillow only, all local |
| Suggest the room (Stage B) | `POST /api/v1/projects/{id}/room-suggestion` sends up to six photos to a vision model and returns a draft: an estimated room, doors, windows and colours. The draft opens in the room builder and changes nothing until Done. Doors or windows that don't fit are listed, not dropped. Providers: `disabled` (default), `fixture` (a labelled fixed room, refused on a public site) and `anthropic` (tested against recorded responses only). Costs: a worst case (about 14 cents for six photos) is reserved before the call and settled to the real cost; its own monthly cap and per-user limit, apart from 3D models |
| Accuracy tool | `roomfit/geometry/compare.py` and `scripts/compare_rooms.py` score an estimated room against a measured one: area error, outline overlap (IoU), wall lengths, ceiling, door and window positions, and wall and floor colour difference (ΔE) |

### Verified

- Backend: 1048 tests passed. New tests cover the room status rules and messages,
  textures, the routes and who may use them, the suggestion providers against
  recorded responses, spend reservation and settling, and the comparison tool.
  ruff, ruff format and mypy are clean.
- `tests/api/conftest.py`'s canonical scene now includes
  `"geometry_status": None, "look": None`. Tests that compare whole scenes are
  just as strict as before.
- **The route safeguard list in `tests/api/test_auth.py` was extended** with
  the five new routes: photo walls, room suggestion, surfaces, one surface,
  and a surface's image. Each new route is checked for sign-in, Origin and
  access by another account. Nothing was removed from the list.
- Web: 424 unit tests passed (new: scaling and status, texture tiling).
  tsc and eslint are clean.
- End-to-end, production build in Edge: 78 passed, 2 skipped (the two
  RF_PERF measurements). New in `photoroom.spec.ts`:
  - scale from one wall, then confirm as measured
  - wall colour and floor texture from a photo, saved and reloaded
  - the test suggestion opened in the builder, accepted and undone
  - `photos.spec.ts` and `workspace.spec.ts` now read the status card's
    `data-status`, with the same strictness as before.
- Browser, on a test room with the test services, nothing saved:
  - scaled the room from one wall to 400 cm; the toolbar badge changed to
    "Scaled from one wall" and the fit check gave the calibrated message
  - made a floor texture from a photo patch and saw it tiled in 3D
  - asked for a test suggestion and opened it in the builder with the photo
    beside it, then cancelled

### Defects found and fixed

- **Flat photos were called blurry.** The first measure (variance of the
  edges) flagged plain walls. It now looks at the strongest edges and skips
  photos with almost no contrast.
- **The end-to-end suite outgrew the rate limit.** The whole suite comes from
  one address, and with the new tests it went over the per-address limit
  meant for one visitor: two tests failed with "Too many requests". **The e2e
  API now runs with `ROOMFIT_RATE_LIMITS=false`** (`playwright.config.ts`).
  The limits are still tested in `tests/api/test_rate_limits.py`, and
  `config.py` still refuses to serve the public with them off. Nothing changed
  for real visitors.
- **New photos didn't reach the colour tools** until the page was reloaded.
  The photo list is now shared by the photos and colours panels.

### Limits

- **No accuracy is claimed.** Measuring it needs one or two real rooms,
  photographed and then measured with a tape. The comparison tool is ready.
- **No real suggestion has been run.** It needs the owner's approval, an
  Anthropic key (ideally with its own spend limit), and the caps set.
- Photos never set sizes on their own. Scaling uses a length the user
  measured, and the other walls follow the tracing.
- A texture is a straightened patch. Lighting changes and anything standing on
  the marked area end up in it.
- Share links and duplicated rooms show a surface's average colour, not its
  texture.
- LiDAR scans and panoramas aren't supported.

## Transformation M5: 3D furniture models (2026-12-02)

**Result: a saved piece can have its own 3D model: a GLB you upload, or one
built from your choices. Making one from a photo is built behind a paid service
that is switched off. Nothing has been bought or called.** Provider comparison
and recommendation: [docs/09-image-to-3d.md](09-image-to-3d.md).

### Built

| Area | What works |
| --- | --- |
| Storage | Migration 0015: `furniture_assets` (one per saved piece; source upload, generated or built; status; front; builder choices; size and triangle count; failure; approval) and `asset_spend`, a ledger of paid generations that outlives deleted pieces and accounts, so the caps can't be reset by deleting. GLBs live in the private bucket under `models/{id}.glb`; deleting a piece, its model or the account queues the file's deletion in the same transaction |
| GLB check | `roomfit/assets/glb.py` reads the container and JSON only. It refuses anything that isn't GLB 2.0, damaged files, buffers or textures loaded from outside the file, Draco or meshopt compression, unknown required extensions, files over 20 MB and models over 300,000 triangles. Each refusal gives the reason in words |
| Upload | `POST /api/v1/library/{id}/model/glb`, raw body. Owner only. The file is served back only to its owner (`GET /api/v1/models/{id}/file`), with the API's usual no-store |
| Builder | `POST .../model/built`: drawers, doors or open shelves in a grid of up to 4 × 6, legs, plinth or floor, bar, knob or no handles, colours from the photo or a picker. Drawn by `lib/three/built.ts`, which fills exactly the measured box. Labelled "Built from your choices" |
| Photo to 3D | `POST .../model/generate` runs only when a provider, key and monthly cap are all set. The paid start is a job that runs once and is never retried; checking on it is free and retried. The result goes through the same GLB check. A failure is shown as failed with its reason; nothing replaces it. Caps: a monthly total across all accounts (counted when queued) and a monthly number per account. Providers: `disabled` (default), `fixture` (a labelled test box, refused on a public site) and `meshy` (API v2 adapter, tested against recorded responses only) |
| Approval | Preview in the library with the front edge marked; turn the model in quarter turns; confirm width, depth and height. A warning names any side stretched or squashed by more than 15%. Approving sets the piece's sizes as measured by you. Only approved models go into rooms |
| In rooms | `appearance.model` (optional, within schema 3) carries the model's id, kind, front and builder choices. 3D stretches the GLB into the item's box; until it loads, or for anyone but its owner, the catalog model is drawn. A piece with a problem is drawn all in the conflict colour. The engine never reads it |

### Verified

- Backend: 996 tests passed (37 new: the GLB check, the Meshy adapter against
  recorded responses, the routes, ownership, caps, a failed generation, file
  clean-up, the scene field). ruff, ruff format and mypy are clean.
- Three existing tests compared an item's appearance as an exact dictionary;
  they now include `"model": None`. Each check is just as strict as before.
- Web: 411 unit tests passed (17 new: the builder's geometry, fitting and
  stretch warnings, and which models go into a room). tsc and eslint are clean.
- End-to-end, production build in Edge: 75 passed, 2 skipped (the same two
  performance measurements that run only with RF_PERF=1). New in
  `models.spec.ts`:
  - upload checked, refused and accepted
  - an 11 MB file that arrives whole
  - turn, size and approve
  - the model saved in the room
  - owner-only file
  - builder to 3D
- Browser, at desktop width with the test service:
  - a built chest of drawers drawn in 3D in the photo's brown
  - a test-service model through processing, the stretch warning and approval
  - a piece with a conflict drawn red

### Defects found and fixed

- **Uploads over 10 MB were cut short.** Next's proxy (`src/proxy.ts`) cuts
  request bodies at 10 MB by default, so photos between 10 and 15 MB were
  already arriving incomplete. The limit is now 21 MB, and the API still
  enforces each limit.
- **The library preview could lock the page.** A callback changed on every
  render and reloaded the model in a loop. Found in the browser and fixed.
- **3D could show an empty frame.** The view draws only when asked, and a model
  arriving after the first frame didn't ask. It now does.

### Limits

- **No real generation has been run.** It needs the owner's approval, a paid
  Meshy account, a key with its own credit limit, and the caps set
  (docs/09). The adapter has only been tested against recorded responses.
- **A worker crash can lose a paid task.** If the worker stops between starting
  a paid task and saving its id, the task is paid for but its model is lost. It
  is never started twice.
- **Shared rooms show the catalog model.** Only the owner's account can load a
  model, so collaborators and share links see the catalog model.
- **Rooms keep the model they were given.** Replacing a piece's model doesn't
  change rooms it is already in. A room whose uploaded model was removed
  shows the catalog model.
- **Fit uses the box, not the model's shape.** Every check uses the confirmed
  box, as for every piece, so a round table still blocks its whole rectangle.
- **Thumbnails haven't changed.** Library thumbnails still show the catalog
  drawing, not the piece's own model.

## Transformation M4: premium visual redesign (2026-12-02)

**Result: RoomFit has its own look, "Tatami Module", a 3D view with real
materials and light, and a first-person walk that can't pass through walls.**
Direction chosen by the owner on the impeccable decision page (code-led; no
image generation was used). Product record: [PRODUCT.md](../PRODUCT.md). Design
system: [DESIGN.md](../DESIGN.md).

### Built

| Area | What works |
| --- | --- |
| Visual world | Stone & Wood only: ivory paper panes joined by 1 px pale-wood lattice lines, sandstone straw floors with olive seams on the 1800 × 900 mm mat module, a charcoal band as the identity rail (header, section joints, closing field). Archivo set wide for page titles and marketing; Schibsted Grotesk for the interface. Tokens in `apps/web/src/app/globals.css` |
| Wordmark | Four 1:2 mats in a pinwheel around a wood square, drawn in SVG (`AppHeader.tsx`) |
| Landing | Headline "Know what fits before you move it." beside the sample room on its mat lattice. The arrangement track (As it is / Option A / Option B) slides like a screen and the furniture glides to match, instantly with reduced motion. A piece that can't stand is drawn as a hatched empty slot with a tag naming its problems. 3D shows beside the plan on wide screens and loads only when asked on phones. Every status and message is the engine's own result |
| 3D materials and light | Soft environment light from three's RoomEnvironment (no image download), a warm sun with soft shadows, neutral tone mapping so finishes keep their colour. Canvas-drawn textures, no files: oak boards, straw mats with olive binding and a weave bump (landing), trowelled plaster bump on walls, wood grain on wood finishes, a weave bump on fabric and bedding. Furniture boxes have rounded edges, shared by size; textures tile in real metres on every part. Skirting boards along the walls, broken at doors; door levers on the latch side |
| Walk | New "Walk" camera: eye height 1.6 m (lower under a low ceiling), starts just inside the first door facing in. Drag to look; arrow keys or W A S D to walk and turn; on-screen buttons to hold (or tap for one 50 cm step or a 15° turn). It keeps 22 cm from every wall and can't enter furniture or fixed obstacles (rugs can be walked on); a blocked step slides along what's in the way. Rules in `lib/three/walk.ts` |
| Landing, after review | One primary action, "Plan your room", which signs in and then opens New room; Sign in is in the band. The steps are three numbered mats with olive binding, joined by charcoal butt joints. The layout promises are ruled rows. Charcoal joints between sections. The track runs the full width under the plan. The empty-slot tag gives the measurement ("needs 600 mm, 200 mm free") |
| Signed-in screens | Same world through the shared styles: band header, wide display titles, square-edged controls (2–4 px corners), charcoal pressed toggles like the landing track, straw floors on room cards |

### Verified

- Web unit tests: 394 passed (new: 5 for walking: wall distance, sliding along a
  wall, turned furniture, rugs, start at the door, a full room).
- eslint and `tsc` clean. impeccable detector: no findings.
- End-to-end: 73 passed, 2 skipped (the two skips are performance measurements that run only with RF_PERF=1). New: the 3D view shows on desktop without asking; a
  walk that stops at the walls; 3D on a phone only when asked.
- 3D frame time (RF_PERF, production build): 5.6 ms median orbiting 20, 60 or
  200 pieces; 95th percentile 27.8 ms for 200 pieces at 4x CPU slowdown.
  Landing first paint 112 ms (176 ms at 4x CPU).
- Browser: landing at 1440 and 390 wide, the 3D overview and eye level, the walk
  (forward, a held turn, taps; stopped at x = 3378 mm in a 3600 mm room, 22 cm
  from the wall), the studio in split view, home, new room, account.
- Finish review (fresh reviewer, impeccable): first verdict "fix" with seven items. After two fix
  rounds every item was resolved. The reviewer accepted two cited
  adaptations: conflicted pieces keep the reserved conflict colour in 3D (a
  problem is never hidden), and catalogue finishes keep their real colours. The
  second verdict was still "fix", for one item: the measured line on the
  empty-slot tag was too small. It was enlarged afterwards and checked in new
  screenshots, but the reviewer did not score it again.

### Defects found and fixed

- The Walk buttons used arrow characters as icons; now drawn icons (found by
  the documenter).

- The header's Sign out button was white with invisible text: `.btn` was
  declared after `.btn-band` and won. The band buttons now come after it.
- Pale woods washed out under the default filmic tone mapping; switched to
  neutral.
- On the narrow landing pane the walk buttons covered the camera buttons; the
  hint moved to the top and the buttons stack above the camera choice.

### Limits

- Walls between the camera and the room disappear because walls are drawn from
  inside only; they do not fade gradually.
- No ambient occlusion (SAO) setting yet; shadows come from the sun only.
- Furniture models are still built from boxes and cylinders, now with rounded
  edges and surface detail; there are no cushion or handle meshes beyond what
  the parametric models already had.
- Texture UVs are projected per face in metres, so grain runs the same way on
  every face; it does not follow the real grain direction of each part.
- The walk uses furniture footprints only: you can't walk under a table or
  past a bed's end at its real height. It never claims anything about fit.
- The studio panels were restyled through shared styles, not redesigned; panel
  collapse and resize from the plan are not built yet.
- Two round handles (split-pane grip, live plan label) still use pill corners
  outside status badges; noted in DESIGN.md, not changed.
- Sign-in pages of the identity provider (Dex, Auth0) are not themed.

## Transformation M3: smarter design (2026-12-02)

**Result: the layout generator and the assistant now judge arrangements the way
a designer would, and change as little as they can.** Details, weights and
trade-offs: [08-design-scoring.md](08-design-scoring.md). The fit engine is
unchanged and still alone decides what fits.

### Built

| Area | What works |
| --- | --- |
| What a piece is for | Bed, bedside table, wardrobe, dresser, desk, desk chair, sofa, armchair, coffee table, TV unit, dining table and chairs, bookcase, rug, from the name, kind and size |
| Design rules | 12 measured preferences (headboard on a wall, bedside tables at the head of the bed, room to open storage, chair at the desk, daylight at the desk, sofa facing the TV, coffee table 35–50 cm away, chairs at the table, clear space inside doors, walking routes, tall pieces on walls, clear floor) plus a cost for moving things. Each score says what was measured. Weights live in a versioned JSON file |
| Three layouts | Functional, Space optimised and Balanced. The search tries suitable spots first (bed head to a wall, bedside tables at the bed, chair at the desk, coffee table before the sofa, TV opposite it), then each profile picks the best remaining arrangement by its own weights. Every option passes the engine. Cards and the option review show the aim and every rule's score |
| Smallest change first | Adding one piece "in front of the bed", "beside", "opposite", "against wall B" or anywhere tries no moves, then one, then two, then (only if allowed) a full rearrangement. Locked pieces and the piece it is placed against never move. If nothing works: a measured no ("the clear space in front of the bed is 90 cm deep; the wardrobe needs 65 cm plus 60 cm to open it") and where it would fit instead |
| Disruptive changes | Moving 3 or more of the user's pieces is a rearrangement. The server works this out from the operations and refuses to apply one without `accept_disruptive: true` (409 `is_disruptive`). The review shows a warning and an "I want my room rearranged" box. Generated layouts get the same check |
| Review | Before / After switch for the plan and 3D; design scores before and after with the rules that changed; "Refine with the assistant" puts the suggestion's title in the assistant's box |
| Assistant (prompt v3, tools v3) | New `place_new_furniture` tool; `arrange_furniture` takes a profile and a required reason; replies carry the disruptive flag and design score changes; the prompt asks for the smallest change and a measured no |

### Verified

- Backend: 959 passed (new: 7 for the smallest-change search, 6 for the
  assistant's place tool, 3 scripted assistant scenarios, 5 for disruptive
  apply in the API, 20 for the seven-room benchmark). ruff, ruff format and
  mypy clean.
- The seven benchmark rooms: every option passes the engine; the Functional
  option meets each room's design expectations; profiles each choose their
  best in turn; the impossible room offers nothing and says why.
- Web unit tests: 389 passed. eslint and tsc clean.
- End-to-end in Edge: 71 passed, 2 skipped (same skips as before), including
  the layouts test with the new confirmation and Before / After.
- In the browser on the test sample room: three options labelled with their
  aims and rule scores; option B's review showed "4 pieces you placed would
  move", Apply stayed disabled until confirmed, Before showed the room as it
  is (3 conflicts), design score 57 → 86. The suggestion was then rejected,
  so the room is unchanged.

### Changed tests (interface changed on purpose)

- `arrange_furniture` takes `profile` and `reason` instead of an option
  number, so `test_arrange_tool.py` asks for profiles; it also now checks an
  unknown profile and an empty reason are refused.
- `test_tools.py` lists the new `place_new_furniture` tool among the allowed
  tools (it adds and moves only; no remove or resize).
- Prompt and tools versions are now 3 in `test_assistant.py`.
- The layouts end-to-end test ticks the new confirmation when the option is
  disruptive, and checks Before / After and the design scores.

### Limits

- There is no stored "function" field: a piece named oddly or in another
  language isn't scored by the relation rules. Adding one needs a schema
  change.
- An access zone covers a whole side, so bedside tables on both sides block a
  bed's side access; the benchmark bed may also be reached from its foot.
- "In front of" is measured from the target's front; the target never moves
  in the small-change tiers, but may in an allowed full rearrangement.
- The search is bounded (400 engine checks, 6 s): "not found" never claims
  "impossible".
- The assistant scenarios are scripted. No live model run was made for this
  milestone (none needed; the approved $2 cap is untouched by tests).

## Transformation M2: rooms of any shape (2026-12-02)

**Result: a room can be any simple polygon (niches, alcoves, chimney breasts,
angled walls, triangles), drawn and reshaped with the pointer.** Schema 3 was
widened, not replaced: every saved room loads unchanged. Engine 0.4.0.

### Built

| Area | What works |
| --- | --- |
| Room rules (API) | 3 to 64 corners at any angle. Walls at least 10 cm (short enough for a niche's returns); the room at least 30 cm across in every direction; corners must turn by at least 1°; walls must not cross. Doors and windows are measured along a wall's true length |
| Engine | All checks already worked on polygons. Furniture placed against a slanted wall by the layout generator is turned to face the room and stepped in just enough that rounding never pushes it through. The tight-fit warning says nothing (rather than something wrong) where a slanted wall is in the way |
| Room builder | Drag a wall (its neighbours keep their direction, so square corners stay square) or a corner; double-click a wall to add a corner, Delete removes it; a Niche tool (width, depth, into or out of the room); click a length to type it; draw a new outline corner by corner. Snaps to 1 cm and lines corners up with their neighbours (Alt for free). Its own undo and redo; arrow keys push the selected wall |
| Nothing dropped silently | Doors and windows move with their wall, or with the part of a wall that was split. An edit that would leave one without wall, put a niche over one, or make a room the API refuses is not kept, and says why. Furniture left outside the new walls is named; it is never moved, and the fit check flags it |
| New room | A third shape, "Custom shape", starts the builder from your measured width and depth |
| Studio | "Edit walls" in the Room tab puts the builder where the plan was, with the 3D view previewing the draft. Done keeps the whole edit as one undo step |
| Rest of the app | Walls past Z are AA, AB; slanted walls are named like "bottom-right". Labels run along each wall and shorten on short walls (plan, builder and printed sheet). Snapping pulls a piece turned to match a slanted wall flush against it; "Back to wall E" in the inspector turns and places a piece against any angled wall. Gap figures are hidden where a slanted wall makes them inexact. New pieces start inside any shape |

### Verified

- Backend: 917 passed, including 8 new engine tests (the niche with a
  wardrobe in it and beside it, a door on a 45° wall with its swing blocked,
  opening length on a diagonal, placements against a diagonal, the layout
  generator in the niche room, a triangle and a gable). ruff and mypy clean.
- Web unit tests: 389 passed (15 for wall editing and the outline rules, 6
  for angled walls in snapping, gaps, placement and labels).
- End-to-end in Edge: the brief's example (400 × 350 room, 80 × 60 niche cut
  with the Niche tool, wardrobe fits in it and conflicts beside it, 3D,
  saved and reloaded) and studio wall editing (drag, typed length, corner
  added, bent and removed, one undo step). Full suite: 71 passed, 2 skipped.
- In the browser on the sample room: niche cut beside the window; the window
  moved to its new wall; fit check and 3D followed.

### Changed tests (rules changed on purpose)

- `test_models.py` and `test_projects.py` used a slanted wall as the example
  of a bad room. Slanted walls are now allowed, so the examples are a room
  with crossing walls, too few or too many corners, a too-short wall and a
  barely-bent wall. The same refusals are still checked.
- Two tests pin the engine version; they now expect 0.4.0.

### Limits

- Walls are straight. A curved wall has to be drawn as several short ones.
- Drawing a new outline is offered only while the room has no doors or
  windows, since they would have no wall to go on.
- Rotations stay whole degrees, so a piece against a wall at an odd angle
  can stand up to about a millimetre off it.

## Transformation M1: direct editing (2026-12-02)

**Result: furniture, doors and windows can be moved, turned and resized with
the pointer on the plan and in 3D.** Every drag is one undo step, saves like
any other edit, and is still decided by the fit engine on release. No new
dependencies: the 3D handles use three's own `TransformControls`.

### Built

| Area | What works |
| --- | --- |
| Plan: turning | A round handle in front of the selected piece. Snaps to 15°; Shift 45°, Ctrl 90°, Alt free. An angle readout follows the pointer |
| Plan: resizing | Squares on each edge. The opposite edge stays put; sizes round to the grid; a drawn size is marked *not measured* (dashed) until confirmed |
| Plan: guides and live check | Dashed guide lines show the wall or piece a drag snapped to. While dragging, a local check (`quickfit.ts`) names overlaps and "Outside the room" at once; the engine's full check runs on release, and is paused during the drag instead of being called every frame |
| Locking | `L` or "Lock in place" in the inspector. A locked piece can't be dragged and says so; its lock badge unlocks with one click |
| Doors and windows | Click one on the plan to select it: drag it along its wall or onto another wall, drag its round ends to change width, flip hinge or swing, type exact sizes, remove. A spot that overlaps another opening or leaves the wall is refused and put back, with the reason |
| Palette | Door, sliding door, open passage and window tiles above the room panel. Drag one onto a wall (a preview shows where it lands and whether it fits) or click a tile then a wall. Typical sizes are labelled as typical until changed |
| 3D | Move and Turn handles on the selected piece: moving stays on the floor, turning about the vertical axis, snapped to 5 cm and 15°. Orbiting pauses while a handle is held; pieces highlight on hover |
| Shortcuts | `?` shortcut sheet, `L` lock, `[` `]` turn 15°, Ctrl+D duplicate, Esc cancels placing. Also in the Ctrl+K command palette |
| Assistant cost | A run costing less than a tenth of a cent says "under $0.001" instead of "$0.000" |

### Verified

- Web unit tests: 368 passed (17 new for turning, resizing, snapping guides,
  walls, palette templates, the quick check and drag history; 1 for the cost).
- End-to-end, production build in Edge: 69 passed, 2 skipped (skips are
  conditional, as before). Four new tests cover plan handles with undo,
  locking, dragging doors and windows from the palette including refused
  spots and save/reload, and the 3D move and turn handles.
- Backend: 909 passed (no backend change in M1).
- In the browser on a sample room: turned a bed with the handle, placed and
  slid a window, moved and turned the bed in 3D with conflicts shown live.

### Limits

- The quick check during a drag covers overlaps and the room outline only.
  Door swings, access zones and walkways are checked on release.
- Resizing works on the footprint (width and depth). Height is still typed.
- On touch screens, plan drags work; the 3D handles are mouse-first.

## Completing the PRD before deployment (2026-12-02)

**Result: every P0 requirement and the P1 items that need no paid service are
built and tested locally.** Not committed or deployed. No new dependencies or
services. What still needs your approval is listed at the end.

### PRD gaps closed

| PRD | Built |
| --- | --- |
| PROJ-01 archive | Archive and restore rooms; an Archived view. Archived rooms keep history and links |
| Screen 1 "Try demo room", beta bar sample project | "Try a sample room" creates the landing page's bedroom, problems included, with no photos needed |
| Screen 2 templates | Five typical rooms on the new-room page; a room started from one is marked as estimated until measured |
| EDIT-01 align | "Push against a wall" (left, top, bottom, right), stopping at an L-shape's inner corner; tested on rotated and tilted pieces |
| Frontend: command palette | Ctrl+K in the studio: views, panels, save, undo, the selected piece's actions, navigation |
| Screen 11 data export, preferences | Download a JSON copy of everything stored (rooms with every version, suggestions, links without tokens, assistant requests, saved furniture, photo download addresses); default unit and reduce motion |
| Screen 12, OPS-01 error capture and usage metrics | Admin view for listed account ids: usage counts, signed-in sessions, monthly assistant spend against the cap, unexpected errors grouped by route and code location, and recent assistant runs as tool steps and cost. It never shows room contents or what anyone typed. Unexpected errors are recorded without request data and kept 30 days |

### P1 items built

| PRD P1 | Built |
| --- | --- |
| Spatial heatmap for clearance | "Clearance map" on the plan: free width between furniture and walls, red under the walkway width, amber up to half again, faint green wider. Drawn in the browser as one small image; labelled as a guide |
| Budget planning and shopping shortlist | Shopping tab: mark pieces still to buy, prices in exact cents, currency and budget, total and amount over or left, and a "Before you buy" list of pieces with unmeasured sizes or that don't fit yet. Also on the printed and shared plan |
| Collaboration: invite editor/viewer, shared annotations | Single-use invitation links (7 days, hashed like share links) as viewer or editor; owner manages members and roles; members can leave. Viewers get a read-only room with 3D and comments and can make their own copy; editors use the full studio. Comments for everyone in the room, resolvable and deletable by their author or the owner |
| Multiple rooms within one project | Rooms can be grouped into a home ("New flat"); the rooms list groups by home. Variants are copies (duplicate) |
| Preferences, accessibility | Default unit and a reduce-motion switch that works even where the device doesn't ask |

### How access works now

Every project query goes through `get_project`/`lock_project` with an explicit
level: `own` (the default), `edit` or `view`. Call sites were widened one by
one: viewing for reading (room, history, suggestions, photos, comments,
copying), editing for changes (saving, restoring, suggestions, layouts,
assistant, photo uploads), and everything else (rename, archive, delete,
homes, share links, invitations, members) stays owner-only. An assistant run,
and the request typed into it, is visible only to whoever started it.
Revisions and suggestions an editor saved stay in the room when that editor
deletes their account (their author becomes empty instead of the rows being
deleted). Invitation tokens are redacted from the access log like share
tokens.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 903 passed (new: archive and homes across users; preferences and export; admin access and error recording without request data; shopping fields; 12 collaboration tests covering what editors, viewers and strangers can and can't do, single-use and expiring invitations, roles never lowered, leaving and removal, history surviving an editor's account deletion, comment permissions). The route safeguard was extended on purpose for each new route |
| Web unit tests | 350 passed (new: wall alignment, clearance grid, money parsing and totals, command filtering, colour and preference helpers) |
| End to end, production build | 65 passed, 2 skipped (RF_PERF). New: sample room, archive and restore, templates, wall push, command palette, preferences and export, admin view refused, clearance map, shopping list with budget on the print page, homes, and a two-browser collaboration run (invite, sign in, join as viewer, comment, single-use link, promoted to editor, removed) |
| Manual | Rooms list, clearance map, Shopping tab and command palette looked at in the development app; test data removed afterwards |

### Defects found and fixed

- Preference changes waited for the server before the screen changed, so a
  checkbox seemed not to respond; they now apply at once and roll back on
  failure.
- The room form could change units under typed numbers if preferences loaded
  late; typing now fixes the unit.
- Five right-panel tabs overflowed with a scrollbar; tighter tabs fit.

### Limits to know about

- Collaboration is not live: two editors saving at once get the existing
  "saved somewhere else" message and reload, rather than seeing each other's
  edits as they happen.
- Invitations are links you pass on yourself; RoomFit sends no email.
- Homes are a label for grouping, not a building with connected rooms.
- The clearance map is a drawing aid computed on a grid (5 cm or coarser in big
  rooms); the fit check remains the authority.
- The admin view is reached by listing account ids in
  `ROOMFIT_ADMIN_USER_IDS`; there is no admin role management in the app.

### Still needs your approval (PRD P1, paid or terms-dependent)

- Floor-plan image import with AI extraction (a paid vision model).
- Furniture sizes from a product URL (retailers' terms; scraping is off-limits
  without permission).
- Turning the assistant on in production (paid model usage, budget caps exist).

## Privacy page draft (2026-12-01)

**Result: drafted from the code, at `/privacy`. Not legal advice and not
reviewed by a lawyer.** Not committed.

- Every statement was checked against the code: what each table holds and when
  it is deleted, the two cookies and the one browser-storage key, what the
  assistant sends (only when turned on), photo cleaning, share links (and their
  noindex header), the cost ledger kept without a user link, and the server log
  fields. Three first-draft claims were removed because nothing implements
  them: notifying users of changes in the app, asking every AI service not to
  store requests (only the OpenAI connection does), and signed agreements with
  each service (yours to accept).
- Your details live in `apps/web/src/lib/operator.ts`. While any is missing the
  page says it is a draft and shows each gap as a highlighted placeholder, so
  it can't go out looking finished by accident.
- Linked from the landing page, the Account page (whose deletion text now also
  names photos and saved furniture) and the shared-room page.
- Readable at 375 px: the "what is kept" list is stacked rather than a wide table.
- End-to-end test: reachable signed out from the landing page, draft notice and
  placeholders present, content present.

## Small product fixes: editing pieces, two colours, photos in duplicates (2026-12-01)

**Result: built and tested locally.** Not committed. No new dependencies or services.

- **Edit a saved piece** in the My furniture panel: name, model, material,
  sizes, whether you measured them, and its photo. Colours already chosen from
  the photo are kept.
- **Two colours.** A piece can have a second colour from its photo for the
  legs, plinths, frames and backs: the parts every model already draws in a
  darker shade. Stored as `appearance.accent_color` (and on saved pieces);
  drawn in 3D and thumbnails. Plans keep the main colour. The engine never
  reads it. Choose "Main colour" or "Legs and frame", then a swatch; "Same as
  main" goes back to the usual darker shade.
- **Duplicating a room copies its photos** as new files, so either room can be
  deleted without touching the other's. Ready photos only (a failed or
  half-processed one is not copied), within the account's photo limit. The copy
  is made by a background job; if the original's files are gone by then, the
  copy is marked failed with a reason.

| Check | Result |
| --- | --- |
| Backend tests | 869 passed (4 new: photo copies on duplicate, a gone original, the account limit; accent colour stored and checked) |
| Web unit tests | 334 passed (2 new: the second colour replaces only structural parts) |
| End to end, production build | 55 passed, 2 skipped. The library test now also sets a legs colour and edits the piece |
| Manual | Two-tone sofa from a drawn photo in the narrow panel; test data removed afterwards |

Defect found and fixed: the development database had not been migrated to the
new column, which the manual check caught (500 on saving a piece); tests use
their own freshly migrated database and were unaffected.

## Deployment preparation: free hosting and Auth0 sign-in (2026-12-01)

**Result: prepared and tested locally, not deployed.** You asked for free
hosting and chose Auth0. No account was created and nothing was published.

### Decided

| Part | Choice | Why |
| --- | --- | --- |
| Web and API | Render free web services, `render.yaml` | $0, deploys from GitHub, TLS included. Sleeps when idle |
| Database | Neon free Postgres | Free with no end date; Render's free database is deleted after 30 days |
| Photos | Cloudflare R2 | 10 GB free, S3 API, works with RoomFit's client (region `auto`) |
| Sign-in | Auth0 | Free plan; standard OpenID Connect, no code change |

### Changed

- **Visitor addresses for rate limits.** On Render the API is reachable
  directly, so trusting `X-Forwarded-For` there could let anyone fake an
  address. The web server now strips any visitor-sent RoomFit headers, takes
  the address the hosting proxy appended, and sends it with a shared secret;
  the API believes it only with that secret (constant-time comparison, must
  parse as an IP address). Serving the public now requires a 32-character
  `ROOMFIT_PROXY_SECRET`. This also closes the local gap noted in Milestone 8
  part 1. Checked with a stand-in API behind a production build: a faked
  `X-Forwarded-For` entry and faked RoomFit headers were not passed on.
- **Health check answers any Host header**, so a platform can probe it from its
  own network; every other route still refuses unknown hosts. The existing test
  that expected the health check to refuse was changed on purpose and now
  checks three other routes instead.
- `ROOMFIT_MAX_PHOTO_PIXELS` (default 50 million, 24 million on the free plan's
  512 MB instance).
- The web build stops with a clear message on Render if the API address is
  missing, instead of quietly calling localhost.
- `render.yaml` and [07-deployment.md](07-deployment.md): accounts to create,
  values to copy, checks after deploying, and what is still missing before
  inviting people.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 865 passed (new: reported address believed only with the secret, wrong or missing secret and bad addresses ignored, short secret refused in production, health check answers any Host while three other routes refuse, smaller pixel limit) |
| Web unit tests | 332 passed (3 new for the visitor address) |
| End to end, production build with the shared secret | 55 passed, 2 skipped |

### Not verified

- `render.yaml` has not been run by Render; the keys were checked against
  Render's Blueprint documentation, not its validator.
- Auth0, Neon and R2 have not been connected; RoomFit has only been tested
  against the local Dex, PostgreSQL and SeaweedFS. Free allowances were read
  from current pages and third-party write-ups and can change.

## Milestone 7: furniture from a photo (2026-12-01)

**Result: built and tested locally, version 1 as planned.** Not committed, so
CI has not run on it. No paid service, no AI, no new dependencies: a photo
gives a piece its colour, never its size or shape.

### Implemented

- **Furniture library** (`/api/v1/library`): pieces you own, saved once per
  account and added to any room. Each has a name, the catalog model it looks
  most like (which sets its kind and its 3D shape), a finish (which sets the
  material), your sizes, and whether you measured them. Checked against the
  catalog: unknown models, finishes a model doesn't come in, and thick rugs are
  refused. Up to 100 pieces; owner-only, other users get 404.
- **One photo per piece**, cleaned of metadata by the same job as room photos;
  a new photo replaces the old one and its files are deleted. Deleting a piece
  or the account deletes its photo files.
- **Colour from the photo.** The photo's five main colours are offered as
  swatches, with a suggestion that skips white, grey and black backdrops. The
  choice is yours; nothing is applied until you pick. It is stored as
  `appearance.color` (optional, plain lowercase hex) and drawn in the plan, the
  3D view, thumbnails and the printed sheet. The engine never reads it.
- **Readable plans with any colour:** catalog finishes are lifted toward paper
  by a fixed amount; a photo colour is lifted further until ink labels on it
  reach 4.5:1 (tested from black to white).
- **Studio:** the left panel's "My measurements" tab is now "My furniture":
  saved pieces with "Add to room", "Save a piece from a photo", and the existing
  one-off form, renamed "Just for this room". The item panel shows "Colour from
  your photo"; choosing a catalog finish replaces it.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 856 passed (15 new: library create, list, update, delete; catalog checks; cross-user 404s; photo cleaning, replacement and file deletion; deletion with piece and account; limits; colour format) |
| Web unit tests | 329 passed (16 new: the colour suggestion, label contrast on photo colours, the finish override, the item a piece becomes, plan ink matching its token) |
| End to end, production build | 55 passed, 2 skipped (RF_PERF). New: save a piece with a photo, use the suggested colour, add it to a room, see it in a second room, delete it |
| Manual, development servers | Saved a desk from a drawn photo, applied the colour, added it, checked plan, 3D and the item panel. The test room and piece were deleted afterwards and the photo files removed by the job |

### Defects found and fixed

- A rate-limit test could fail on a slow machine because the allowance refilled
  during the test; the limiter's clock is now frozen in those tests.
- The library header and the sizes line wrapped in the narrow panel.

### Limits to know about

- **The model is the nearest catalog shape.** A piece looks like one of 20
  parametric families in your colour, not like the product in the photo.
- One colour per piece: a two-tone sofa is drawn in one colour. (A second
  colour for legs and frames was added later the same day.)
- Sizes are typed, never read from the photo. Product-listing sizes should be
  left unconfirmed until measured.
- The suggestion is a heuristic; a piece photographed against a coloured wall
  may suggest the wall.
- Editing a saved piece's sizes, model or name is possible through the API but
  not yet in the panel (delete and save it again). (Added later the same day.)
- Rooms keep their own copy: changing a saved piece does not change rooms it is
  already in.

## Milestone 6, part 1: private photo storage, durable jobs, rooms started from photos (2026-12-01)

**Result: built and tested locally.** Not committed, so CI has not run on it.
No paid service, no AI: nothing is measured or recognised from photos. One new
dependency, Pillow (image decoding), and one new local service.

**Storage substitution.** You chose MinIO, but its images are no longer
published: Docker Hub reports `minio/minio` does not exist, and quay.io
refuses access without an account. The local storage is therefore SeaweedFS
4.56 (Apache 2.0, `chrislusf/seaweedfs`). RoomFit only uses the plain S3 API
(put, get, delete, bucket check), so MinIO, Amazon S3, Cloudflare R2 or any
S3-compatible service can replace it through settings.

### Implemented

- **Rooms started from photos.** "No measurements yet? Start from photos" on
  the new-room page. Rough sizes are saved with `room.size_estimated: true`
  (schema field, default false, so older rooms count as measured). The engine
  checks everything as usual but adds a `room_size_estimated` warning, so the
  room cannot reach "passed all checks" until you tick "I've measured every wall
  and the ceiling". Engine version 0.3.0.
- **Photos as private references** in the studio's Room tab: add, view larger,
  delete, with hints for low resolution, too dark or too bright. They never set
  a size. Not included in share links or printed plans.
- **Upload API** (`/api/v1/projects/{id}/photos`): the raw file as the body
  (JPEG, PNG or WebP; the first bytes must match the declared type), up to
  15 MB (the 512 KB limit stays for every other request), 12 per room, 200 per
  account. Owner-only; another user's room or photo answers 404. Images are
  served by the API after the ownership check: the bucket is never public.
- **Metadata removal** (`roomfit/photos/processing.py`): decoded, turned upright
  from the EXIF orientation, re-encoded from pixels only as JPEG (longest side
  2560 px, plus a 480 px thumbnail). EXIF (including GPS and camera serial),
  XMP, comments, PNG text and colour profiles are not carried over. Over 50
  megapixels is refused before decoding. The original upload is deleted once
  processed, or when processing gives up.
- **Durable jobs** (`roomfit/jobs/`): a PostgreSQL queue claimed with
  `FOR UPDATE SKIP LOCKED` and a 5-minute lease, retries with doubling delays,
  a give-up handler, and jobs that are only visible if the transaction that
  added them commits. Run `python -m roomfit.jobs.worker`, or set
  `ROOMFIT_JOBS_IN_PROCESS=true` (development, end-to-end tests).
- **Deletion reaches storage.** Deleting a photo, a room or the account queues
  deletion of the files in the same transaction. A photo deleted mid-processing
  leaves no files.
- **Start-up guard:** serving the public needs an https storage address and a
  non-local storage key.
- Signing requests (AWS Signature Version 4) is written here, about 60 lines on
  the existing HTTP client, instead of adding an SDK. It matches AWS's two
  published S3 examples.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 841 passed (44 new: signing against AWS's examples; metadata removal including GPS, serial, comments, PNG text and ICC; orientation; transparency; refusals; the queue's retry, backoff, give-up, permanent failure, lease expiry, crash on the last attempt, rollback; upload, view, limits, cross-user 404s, file deletion with photo, room and account; storage down; the estimated-room warning on golden scenes) |
| Web unit tests | 313 passed |
| End to end, production build | 54 passed, 2 skipped (RF_PERF). New: start from photos, estimated warning, upload, view, refuse a fake JPEG, confirm measurements, save, reload, delete |
| Manual, development servers | Created an estimated room, uploaded a photo, viewer, confirmation; the browser reported nothing blocked. The test room was deleted afterwards and its files were removed by the job |

### Defects found and fixed

- The photo viewer's image collapsed to zero height inside its flex column;
  now sized from the photo's dimensions.
- SeaweedFS gives each bucket its own volumes; a low volume cap made uploads
  fail with HTTP 500 once a second bucket existed. The cap is now 64.

### Limits to know about

- **Nothing is inferred from photos.** "Start from photos" means rough sizes
  you type, plus photos to look at. A vision model that drafts the shape or
  marks doors would be a paid service and needs your approval.
- The uploaded original, with its metadata, sits in private storage for the
  seconds until the job processes it.
- Colour profiles are dropped, not converted, so photos from wide-gamut
  cameras can look slightly less saturated.
- Duplicating a room does not copy its photos. (It does since the small
  product fixes.)
- The account limit can be exceeded by one if two uploads to different rooms
  race; the room limit is exact.
- Production storage (bucket creation, encryption at rest, lifecycle rules for
  stray uploads, backups) depends on the hosting choice. The restore drill
  covers the database, not the photo files.
- Main colours are computed and stored but not used yet; Milestone 7 (furniture
  from a photo) is meant to use them.

## Milestone 8, part 1: rate limits, Content-Security-Policy, restore drill (2026-12-01)

**Result: the parts that need no hosting decision are built and tested
locally.** Not committed, so CI has not run on them. No new dependencies, no
services, no cost. Monitoring, hosted backups, privacy pages and an
independent security review still depend on choosing hosting and a sign-in
provider.

### Implemented

- **Per-client rate limits** in the API (`roomfit/api/ratelimit.py`): token
  buckets keyed by the client address. Sign-in start and callback: 20 at once,
  then one every 15 s. Public shared links: 60, then 1 a second. Everything else
  under `/api/`: 600, then 10 a second (dragging furniture asks for a fit check
  up to about 8 times a second). `/api/health` is exempt. Over the limit: 429
  `rate_limited` with `Retry-After`. The API refuses to serve the public with
  `ROOMFIT_RATE_LIMITS=false`.
- **Content-Security-Policy on every page** (`apps/web/src/proxy.ts`): scripts
  run only with a fresh 128-bit nonce per request (`'strict-dynamic'`), no
  `unsafe-eval` in production, nothing from other origins, no plugins, no
  framing, `base-uri 'none'`. Inline style attributes stay allowed, because React
  renders some and they cannot carry a nonce. Every page now renders per request
  so its scripts get that nonce.
- Also `Cross-Origin-Opener-Policy: same-origin` and a `Permissions-Policy` that
  turns off camera, microphone, location, payment and USB. Milestone 6 will need
  to revisit camera if it captures photos in the page.
- **Restore drill** (`scripts/restore_drill.py`): dumps the local database in
  PostgreSQL's custom format, restores it into a scratch database, and compares
  row counts for every table, the schema version, and a checksum of every row
  of the core tables.

### Verified

| Check | Result |
| --- | --- |
| Backend tests | 797 passed, three runs in a row (11 new: which paths get which limit, burst and refill, separate allowances, forgetting refilled clients never resets a drained one, 429 with `Retry-After` over HTTP, health exempt; the start-up guard refuses limits turned off) |
| Web unit tests | 313 passed (5 new for the policy) |
| End to end, production build | 52 passed, 2 skipped (the RF_PERF measurements). New: the policy header has a fresh nonce on every request and Next.js puts it on its scripts; the studio, 3D view, sharing, printing, landing and shared page run with no violation reported by the browser. The whole suite ran under the new limits without tripping them |
| Landing load | Largest paint 248 ms on localhost (272 ms before every page rendered per request), same 159 kB of JavaScript |
| Restore drill | Matches: 19 checks on the development database (15 rows, schema 0007), about 15 s |
| Security review | Nothing found at its bar. A review by the author of the code, not an independent audit |

### Defect found and fixed

The first rate-limit tests called the sign-in route without the test
provider, which opened a real connection to the local Dex and left it open. A
later, unrelated test then failed on the unclosed-socket warning. They now
use the callback route, which shares the sign-in allowance and contacts no one.

### Limits to know about

- **Buckets live in each API process's memory.** With several processes the
  real limit is multiplied by their number, and a restart resets them. Limits
  at the hosting edge are still needed.
- **Client addresses need correct proxy settings.** Next.js passes on a
  browser's `X-Forwarded-For` unchanged and does not add the visitor's address.
  A deployment needs a proxy in front of Next.js that appends the visitor's
  address, and uvicorn's `--forwarded-allow-ips` set to the Next.js server's
  address only. Otherwise visitors can fake addresses or all share one
  allowance. Locally, uvicorn trusts 127.0.0.1, so the header can be faked on
  your own machine.
- Clients are addresses, so people behind one office or mobile network share an
  allowance. The limits are generous for that reason.
- The restore drill proves the procedure on local data. Production backups
  (schedule, retention, point-in-time recovery, encryption, how deletion reaches
  them) depend on the hosting choice.
- Load measured on localhost only.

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
- There was no rate limit on the public shared-room endpoint at this point;
  Milestone 8 part 1 added one.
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
- Rate limits on sign-in and the API (added in Milestone 8 part 1, per process;
  edge limits still needed).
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
