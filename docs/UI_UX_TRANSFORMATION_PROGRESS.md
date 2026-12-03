# UI/UX transformation: Architectural Cinema

Working record for the redesign brief of 2026-12-03. Each phase lists what was
done, how it was checked, and what is still open. Screenshots are in
[docs/ui-transformation/](ui-transformation/): `before/` was captured from the
running app before any change, `after/` at the end.

## Phase 0: audit and baseline

Captured on the local stack (dev build, test account `ben@example.test`, the
sample bedroom) at 1440 x 900 and 390 x 844: landing, rooms, new room, studio
(resting, item selected, Room panel, wall builder, catalog, suggestions,
layout options).

### What works and must be preserved

- One scene reducer (`lib/scene/store.ts`) with undo/redo, a gesture start so a
  whole drag is one undo step, and `isDirty` against the saved revision.
- Live validation (`useLiveValidation`): server fit report, quick local check
  while dragging, freshness states. Conflict ids tint the plan and 3D.
- Previews never change the editor: proposals, revisions and layout options are
  drawn instead of the editor's scene, with ghosts for what moved; apply goes
  through the server with conflict/disruptive confirmation and is undoable.
- PlanView (1,004 lines): pan/zoom, drag, rotate handle, resize, snapping,
  clearance map, tagged empty slots, door/window placing by clicking a wall.
- RoomView3D (1,119 lines): PBR materials, RoomEnvironment light, sun with
  shadows, TransformControls gizmo (move/turn), camera presets, a walk mode
  that cannot pass walls, photo-derived surfaces, GLB models.
- RoomBuilder: polygon rooms, move walls, add niche, draw outline, keyboard
  paths, inline wall lengths.
- Catalog (20 families, sizes, finishes, favourites, recent), My furniture
  (photo colours, GLB upload, model builder), Shopping, History and comments,
  Share links and invitations, printable sheet, command palette (Ctrl+K),
  shortcut sheet, account preferences (unit, reduce motion).
- Accessibility work: WAI-ARIA tabs, keyboard alternatives, axe checks on
  eight screens, reduced motion.

### What to redesign

| Screen | Problem found |
| --- | --- |
| Studio | A three-column dashboard: 17 rem left panel and 21 rem right panel are always open, so the plan and 3D share about 55% of a 1440 px screen. Two toolbars of segments and checkboxes sit above the canvas. |
| Studio | Selecting a piece opens a long form (name, lock, three sizes, look, two centre coordinates, four push buttons, rotation, duplicate, remove). Common actions (turn, duplicate, lock, delete) need a scroll. |
| Studio | Doors and windows are hidden two clicks deep (Room tab, then a palette); walls are a third button in the same panel. |
| Studio | The fit check fills the right panel with a long list and a disclosure even when the user is furnishing. |
| Studio | Status messages for previews are full-width bars that push the canvas down. |
| 3D | Hard outline strokes on every box read as a diagram; no contact shadow grounds furniture; changing camera preset remounts the canvas (a flash, the view resets). |
| Room builder | Correct, but presented as a mode inside the same dashboard with an explanatory paragraph in the left panel. |
| Catalog | Dense list of pill filters, two selects and small cards in a 17 rem column. |
| Layout options | Three tall cards of text metrics; the room previews are small and identical in weight to the text. |
| Assistant | Off by default; when on it is a text form inside the Suggestions tab. |
| Landing | Good, honest demonstration (real engine results), but the Tatami lattice reads as a document, and the 3D room is a third of the hero. |
| Rooms | Plain floor-plan outlines on cards; six icon buttons always visible on each card. |

### What to simplify, merge or move out of the default view

- Merge the two canvas toolbars into one floating bottom dock (view mode, snap,
  clearance, unit). Room status moves beside the room name.
- Left panel becomes a tool rail; Furniture and Room open a drawer only when
  chosen. Door, Window and Walls become one-click tools on the rail.
- Right panel becomes a docked tab strip; its drawer opens on demand (an item
  selected, the status chip, a tab click) and closes with Esc or its close
  button. Tabs, names and panels stay the same, so nothing is lost.
- Item editing gets a floating action bar on the canvas (turn, duplicate, lock,
  push to wall, delete, details). The full form stays in the Item tab.
- Preview notices become a floating banner over the canvas instead of a bar.

### Must remain reachable through advanced controls

Exact sizes and coordinates, rotation in degrees, access space settings,
fixed obstacles, design rules, units, the clearance map, history and
comments, shopping and budget, photos, photo-derived looks, share links,
printable plan, keyboard shortcuts, the command palette.

## Phase 1: design system

Tokens live in `apps/web/src/app/globals.css` (`@theme`), fonts in
`apps/web/src/app/layout.tsx`.

- Palette moved to the brief's: Porcelain `#f5f1ea` (paper), Limestone
  `#d9c8b0` (straw), Deep Graphite `#292e2c` (ink, band, primary button),
  Natural Oak `#ad805f` (wood, the warm accent and the landing's call to
  action), Muted Sage `#748f82` (olive; the deeper `#47604f` carries selection
  and focus, where text contrast needs it). Conflict, caution and valid
  colours are unchanged: they are the engine's states, not decoration.
- Type: Mona Sans (width axis) for the interface, Jost light for display
  sizes only.
- Radii 6 / 10 / 12 / 14 / 20 px; two graphite-tinted shadows (raise, float);
  one translucent surface (`.veil`) for controls that float over the canvas,
  where the room must stay visible behind them.
- Components: buttons (primary graphite, accent oak, quiet, icon), segments
  (light and dark), 40 px tools, chips, keyboard keys, skeletons, and a CSS
  tooltip that never joins the accessible name (every tipped control carries
  its own `aria-label`).
- Motion tokens: one exponential ease-out, rise / drawer / fade keyframes,
  all off under reduced motion (system setting or the account preference).
- The plan and the 3D view share colour constants with the tokens
  (`features/studio/colors.ts`); `design-tokens.test.ts` keeps the plan ink in
  step with `--color-ink`.

## Phase 2: canvas-first studio

The studio was one column of panels beside a plan. It is now a canvas with
floating tools, drawers that open only when asked for, and a details dock.

- **Top bar** (`StudioHeader`): back, room name, room status, the fit verdict
  as a button that opens the fit check, save state, commands (Ctrl K), undo,
  redo, share, save.
- **Tool rail** (`ToolRail`): Select, Furniture, Room, Door, Window (click
  then a wall, or drag onto a wall), Walls (the room builder), Arrange
  (suggestions and layouts). Labels show under the icons on wide screens.
- **Drawers** (`Drawer`): Furniture and Room on the left, Details on the
  right (`InspectorDock`: Fit, Item, Shopping, Suggestions, History as a
  vertical tab strip with badges). Panels stay mounted while hidden, so
  half-typed forms survive. Below 1536 px wide the two drawers take turns.
- **Canvas dock** (`CanvasDock`): Plan / Split / 3D, Snap, Clearance map,
  units.
- **Selection bar** (`SelectionBar`): the selected piece's name and size,
  turn left/right, back against the nearest wall (smallest move), duplicate,
  lock, details, remove. Each is one store update, so one undo step, checked
  by the engine like any other edit.
- Selecting a piece no longer opens the details drawer; once the person
  opens Details, it follows the selection until they close it.
- **3D**:
  - Camera presets glide (700 ms, exponential ease-out); they jump under
    reduced motion.
  - The move/turn handles use the palette (oak, sage, graphite) via three's
    `setColors`.
  - Soft contact shadows ground every piece except rugs, and a shade along
    the foot of each visible wall gives the room's corners depth. Both are
    canvas-drawn textures: no image downloads.
  - The overlays moved to the canvas corners on translucent surfaces.

Checked: `tsc`, `eslint` and the 426 unit tests pass. Screens were captured
at 1440 x 900 (resting, piece selected, each drawer, builder, suggestions)
and 390 x 844. Open for Phase 8: on phones the tool rail and the details
tabs are two separate bars and should become one.

## Phase 3: room builder

`features/roombuilder/RoomBuilder.tsx`. The geometry (`lib/scene/roomEdit`)
and the builder's own history are unchanged.

- The tool strip became floating controls on the plan: Move walls / Add
  niche / Draw outline with icons, niche size options beside them when that
  tool is on, and undo, redo, Cancel and Done on the right.
- Clicking a wall's length (or Enter on a selected wall) opens the length
  field on the label itself, kept inside the canvas near its edges.
- In the studio, the walls drawer now shows floor area, perimeter and corner
  count, every wall's length as a field (focusing one selects that wall on
  the plan; a refused length says why and puts the old value back), and the
  plan gestures. The new-room form keeps its inline builder without the
  panel.
- Notices float above the canvas dock instead of under it.
- Doors and windows: dragged from the rail or the Room drawer's palette onto
  a wall, with the plan's existing drop preview.
- First-use hint (`lib/firstUse.ts`): a one-time note above the dock on how
  to move and select pieces, gone after the first press in the canvas; an
  empty room says how to add the first piece. Neither takes clicks.

## Phase 4: furniture

- **Drag onto the plan** (`features/catalog/furnitureDrag.ts`, `PlanView`):
  catalog cards and the header of each "My furniture" piece drag onto the
  plan. While hovering, the plan draws the footprint under the pointer on
  the snap grid (Alt for free placement) with the same quick check a drag
  uses: sage when it fits, red with "Overlaps" or "Outside the room" when it
  doesn't. The drop adds the piece at that point through the ordinary `add`
  action (one undo step; the engine checks it like any edit). Verified in a
  browser: dragging the armchair onto the sample bedroom added it, selected
  it, and the fit check counted its overlap.
- **Catalog**: category chips on one scrolling row instead of three wrapped
  rows; cards lift on hover; a quick-add button on each card adds the piece
  in the card's size and first finish (the detail view still offers every
  size and finish).
- **Item inspector**: grouped as Size, Look (model and finish swatches),
  Place (centre from left, centre from top, rotation, lock), the space
  needed to use it, then an Advanced section (push against a wall, back to
  an angled wall, height above floor). Turn buttons moved to the selection
  bar. The unconfirmed-sizes warning is one line with its button.
- **Honest labels for your own furniture**: already in place and kept:
  each library piece says how it is drawn in 3D ("Drawn with its catalog
  model", its uploaded or built model, or a test model), and an unapproved
  model is "Not used in rooms until you approve it".
- **3D**: raised pieces (height above floor > 0) get no contact shadow.

## Phase 5: AI and layouts

- **Command bar**: the top bar's commands button became a search-style bar
  (Ctrl K). It reads "Find a command…" unless the server reports a
  configured assistant (`GET /v1/assistant`, `enabled`), when it reads
  "Find a command or ask…" and the palette adds one last choice, "Ask the
  assistant: …". That only puts the text in the assistant's box on the
  Suggestions tab: the person sends it, and anything it suggests still goes
  through review and approval. On the local stack no assistant is
  configured, so no AI control appears anywhere.
- **Layout options**: the comparison now has the canvas to itself (the right
  drawer opens only to report a failure) and says in its header that the
  room hasn't changed. The option review has an A / B / C switch.
- **Animated switching** (`lib/scene/glide.ts`, `features/studio/useGlide.ts`):
  going into an option, between options, or back to the room slides every
  piece from where it was drawn to where the next scene puts it (700 ms,
  exponential ease-out, the short way round for turns), in the plan and in
  3D at once. Only drawing changes: an in-between scene is never checked,
  saved or edited, and the plan is read-only while it moves. Off under
  reduced motion. Proposal before/after is not animated, so what the
  person compares is always exact. Unit-tested blend; measured in a browser
  (the bed passes through in-between positions and ends exactly on option
  B's).
- **Preview notes** moved from the canvas's top edge (where they covered the
  3D camera controls in split view) to above the dock.
- **Proposals**: the review keeps its before/after switch, the dashed
  outlines of where pieces were, the reasons, and the explicit confirmation
  before applying.

## Phase 6: photos and models

- **From photos to a measured room** (`features/photos/PhotosPanel.tsx`):
  while the room's size is still a guess, the Photos section is four steps,
  each one's state read from real data, never from a timer: 1 add photos
  (done once one is ready), 2 note which walls each shows (done when every
  wall is in a photo), 3 draw the walls (done once the room is scaled from a
  measured wall), 4 measure one wall to set the scale ("Go to Room size"
  scrolls to the room status and puts focus in its first field). The next
  step is marked `aria-current="step"` and each title says its state to
  screen readers. A measured room keeps a plain Photos section, since the
  photos are then reference and the source of colours and textures.
- **Upload**: a drop area takes photos dragged from the desktop as well as
  the button; it counts uploads in progress, and while the server prepares
  photos a single status line says what it is doing (removing location and
  camera details, checking the light). Tiles show the wall letters each
  photo is tagged with. The full-size viewer sits on the night colour.
- **Fixed**: tapping two wall letters quickly in the photo viewer lost the
  first tap (the second request was built from the photo as it was before
  the first answer came back). Tags now apply at once and save one after
  another; only the latest answer updates the viewer.
- **Suggesting a room from photos** (`RoomSuggestion.tsx`): when the paid
  service is off, the panel says "Off" and the server's reason as a plain
  statement, with no button that looks like it might work, and "Trace the
  walls" (the room builder, with the photos beside it) is the way forward.
  When it is on, the suggest button, the monthly count, the test-service
  label and the "nothing changes until you press Done" draft review are
  unchanged. A measured room shows the block only when the service is on.
- **3D models for saved pieces** (`features/library/ModelSection.tsx`): the
  three ways to get a model are cards with an icon, what each does and what
  it needs. "Make it from the photo" carries an "Off" tag and the server's
  reason, and is disabled (not hidden, so the person learns it exists and
  why it can't run); with the test service it says "Test service"; with the
  paid one, how many are left this month. A model being made shows a moving
  bar beside its status text. Labels for where a model came from are
  unchanged.
- No paid service was turned on, and no key or setting was changed.

## Phase 7: landing, rooms and secondary screens

- **Landing** (`features/landing/LandingPage.tsx`, `SampleRoom.tsx`): the
  first view is a graphite stage, edge to edge. Left: "Your space.
  Reimagined.", "Design it. See it. Make it fit.", one plain sentence on
  what is checked, then **Start designing** (oak, sign-in then a new room)
  and **Explore demo**. Right: the sample bedroom in 3D on a graphite field
  (`RoomView3D stage="night"`), the plan floating over its corner with the
  slot tags drawn larger so they stay readable at that size, and a sliding
  As it is / Option A / Option B switch beneath. The statuses and messages
  under it are still the engine's own (samples.json), with the note that
  says so.
- **Explore demo** is a real mode, not an anchor: the copy column folds away
  (`grid-template-columns` transition, made inert), the room takes the
  whole stage, focus moves to "Close demo", and Escape or the button gives
  the page back with focus on Start designing. Phones keep "See it in 3D"
  (3D loads only when asked), and exploring on a phone loads it.
- The old lattice frames (wood gaps, seam borders) are gone: steps are
  floating cards with large light numerals, the layouts section sits on
  limestone, and the closing band is graphite with the same oak action.
- **Rooms gallery** (`features/projects/RoomCard.tsx`,
  `components/ActionMenu.tsx`): cards are the plan drawing on a raised
  porcelain tile that lifts on hover, with name, fit status, item count,
  room-size status and last edit beneath. Every action lives in one menu
  (WAI-ARIA menu: arrow keys, Home/End, Escape returns focus), opened from
  the card's ⋯ button or by right-clicking anywhere on the card: Open,
  Rename, Duplicate, Put in a home, Archive / Restore, Delete… (still
  confirmed in a dialog). Shared rooms offer Open, Make your own copy and
  Leave. Four columns on wide screens, skeleton tiles while loading.
- **New room**: template chips, a floating form panel, a larger Create
  button; drawing a custom shape now shows the wall-length list and floor
  figures beside the drawing (the builder's panel, previously only in the
  studio).
- **Account**: sections are floating panels; account deletion is a
  bordered danger panel. **Shared room**: the 3D view is a floating panel.
  Privacy and print were left as they are (reading and paper layouts).
- e2e updated for the new names, not weakened: the landing heading and
  "Start designing" (still two sign-in links), a new test for Explore demo
  and Escape, and room actions go through the menu (`roomAction` helper)
  with the same assertions after each.

## Phase 8: motion, responsive, accessibility and QA

- **Motion**: one ease (`--ease-out-expo`) for every move; panels rise 6 px
  and fade (220 ms), drawers slide from their edge (260 ms), furniture
  glides between layouts (700 to 750 ms). Every animation and transition is
  instant under `prefers-reduced-motion` or the Account's reduce-motion
  setting (unchanged mechanism, checked again for the new parts).
- **Tooltips** show on hover only where there is a hover (a tap on a phone
  no longer leaves one stuck on), and on keyboard focus everywhere.
- **Phones (390 px)**: the studio header is two rows (where you are, undo,
  Save; then fit status, room status and Share as an icon) instead of
  three; the view dock keeps its buttons and hides only their words (the
  names stay for screen readers); below the canvas the parts come in task
  order: tools, detail tabs, then the open drawer. Before this the detail
  tabs sat about 2,000 px below the canvas. The empty-room hint names the
  real steps ("Open Furniture in the tools, then drag a piece onto the plan
  or choose one to add it").
- **Readable text**: the landing plan's lettering is sized from the size
  the plan is actually drawn at, so tags and wall lengths stay at 12 px or
  more at 1280 px and 390 px (they had dropped to 7.6 to 9.4 px); measured
  again in the browser with no text under 12 px.
- **Accessible names** (found by the axe run in e2e, WCAG 2.5.3 "label in
  name"): the command bar's spoken name now matches its visible words, with
  the Ctrl K hint shown but not read, and the rail's Furniture tool shows
  "Furniture" (it showed "Furnish" while being named "Furniture"). The
  unconfirmed-size notice in the item details carries its caution icon again
  and its original wording ("These sizes are unconfirmed. Check all three
  against a tape measure."), which an earlier phase had shortened.
- **Fixed, found by the e2e run**:
  - The preview banner had been shortened in an earlier phase and lost
    "editing is paused", and the layout comparison showed no banner at all.
    The original wording is back everywhere ("Your room has not changed,
    and editing is paused"), and the comparison says it too.
  - In the room builder the tool rows floated over the top wall, so a click
    meant for that wall (adding a niche) landed on the toolbar. The drawing
    now starts below the tools (measured, so it follows their height), and
    the tools take two rows instead of three on the new-room page.
  - The snap and clearance-map toggles hid their checkbox as a 1 px box, so
    a click landed on its label. The checkbox now covers the whole tool.
  - The 3D move and turn handles were reported where the camera had been
    one frame earlier (frames are drawn only on demand), so a drag started
    in the wrong place. The camera's matrices are refreshed first.
- **e2e flows**: selecting a piece no longer opens its details by itself
  (Phase 2), so tests that type into the item details open the Item tab
  first (`showItem` helper); the engine's reasons are read on the Fit tab
  (opened before checking a message is shown, and before checking it is
  gone, so that check still means something); the furniture form is
  reached through the Furniture drawer when a details tab has closed it;
  the builder's walls are scrolled into view before a click; the 3D
  picture comparison moves the pointer off the header first, since a
  tooltip there hangs over the canvas. Every assertion is unchanged, and
  the preview test gained one (asking for Furniture during a preview still
  offers nothing to add).
- **Design record**: DESIGN.md now describes Architectural Cinema (tokens,
  shadows, the night stage, the canvas layout, the action menu, steps,
  motion); PRODUCT.md's palette commitment is the brief's palette and
  pinned landing copy.
- **Checks run at the end** (all on this machine, local stack):
  - Type check (`tsc`) and lint (`eslint`, whole web app including e2e):
    clean. Unit tests (Vitest): 28 files, 431 passed. Backend (pytest):
    1050 passed.
  - End-to-end (Playwright, Edge, against a production build, which also
    proves the production build): 86 passed and 1 failed on the last full
    run. The failure was a dropped connection between the web server and the
    API on one photos request (`ECONNRESET` in the web server's log), not a
    wrong result; that spec run on its own passed 10 of 10. The two
    performance specs are skipped unless `RF_PERF=1`; run that way, both
    passed.
  - Accessibility: axe (WCAG 2.1 A and AA) finds no serious or critical
    problem on the rooms list, new room, studio, studio room panel, room
    builder, account and privacy pages (the e2e accessibility spec).
- **Performance** (production build, Edge, this machine; a 60 Hz display,
  so 16.7 ms is the frame floor, where the earlier record in
  docs/04-milestone-status.md was taken at about 180 Hz):
  - Landing: first and largest paint 228 ms (468 ms with the CPU slowed
    4x), layout shift 0.038, 450 kB of compressed JavaScript (was 159 kB):
    the hero now loads the 3D room at once on wide screens, after the first
    paint. Phones still load 3D only on request.
  - Studio: 511 kB of compressed JavaScript on a cold load, 263 kB of it 3D
    (the 3D part is unchanged). Orbiting the camera at full CPU speed holds
    the frame floor (p95 16.8 to 17.1 ms with 20, 60 or 200 pieces). With
    the CPU slowed 4x, p95 is 50, 83 and 183 ms. The same run with the new
    contact shadows and wall shade compiled out gave the same figures, so
    they are not the cost; this case is CPU-bound rendering of many pieces.
- **Design check** (Impeccable detector on the running pages): what remains
  is the porcelain ground flagged as a common cream palette (pinned by the
  brief, kept) and Mona Sans flagged as an overused face (the existing UI
  face, kept; listed under remaining work).

## Progress

- [x] Phase 0: audit and baseline screenshots
- [x] Phase 1: design system
- [x] Phase 2: studio
- [x] Phase 3: room builder
- [x] Phase 4: furniture
- [x] Phase 5: AI and layouts
- [x] Phase 6: photos and models
- [x] Phase 7: landing, rooms, secondary screens
- [x] Phase 8: motion, responsive, accessibility, QA

## After screenshots

`docs/ui-transformation/after/` holds the same 16 views as `before/` (same
names, same sizes, dev build, test account `ben@example.test`, the Next.js
dev indicator hidden), plus three new interactions:
`desktop-landing-explore.png` (Explore demo), `desktop-rooms-menu.png` (a
room card's action menu) and `desktop-studio-photo-steps.png` (photos to a
measured room).

## Remaining work

- Mona Sans is flagged by the design detector as an overused face. It is
  the existing UI face and was kept; choosing another is a brand decision.
- The `.impeccable/design.json` sidecar still describes the old Tatami
  Module system; `/impeccable doctor` reports and repairs that drift.
- Privacy and print pages keep their reading and paper layouts (not
  restyled beyond the shared tokens).
- The admin screens were not seen in this pass (the test account is not an
  admin).
- Paid services (room suggestion from photos, model generation, the
  assistant) stayed off; their "off" states were designed and tested, the
  paid paths were not run.
- On phones the studio is usable but dense; a dedicated touch layout
  (bottom sheet for details, larger handles) would be the next step.
- With a slowed CPU and many pieces, 3D frame times are long (see above);
  instancing repeated parts would be the place to start.
