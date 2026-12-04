---
name: RoomFit AI
description: Know what fits. Make your space work.
colors:
  paper: "#f5f1ea"
  sheet: "#fbf9f5"
  wash: "#eee8de"
  line: "#e0d6c7"
  ink: "#292e2c"
  muted: "#5b615d"
  accent: "#47604f"
  accent-wash: "#e2eae4"
  olive: "#748f82"
  wood: "#ad805f"
  wood-ink: "#7a5539"
  wood-wash: "#f2e8dc"
  band: "#292e2c"
  band-text: "#f5f1ea"
  band-muted: "#c2bbaf"
  stage: "#ddd4c5"
  night: "#1d2120"
  night-raised: "#2a2f2d"
  night-line: "#3b413e"
  night-muted: "#aaa497"
  straw: "#d9c8b0"
  straw-light: "#e8dccb"
  seam: "#748f82"
  conflict: "#a3361f"
  conflict-wash: "#f6e3dc"
  conflict-3d: "#c4553a"
  conflict-glow: "#f0a08b"
  caution: "#8a5a00"
  caution-wash: "#f5ead3"
  caution-glow: "#e7c27e"
  valid: "#2e6b45"
  valid-wash: "#e1eee5"
typography:
  display:
    fontFamily: "Jost, ui-sans-serif, system-ui, sans-serif"
    fontSize: "5.25rem"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Jost, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.556
  body-lead:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.556
  body:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  section-title:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.429
  control:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.429
  label:
    fontFamily: "Mona Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.333
  wordmark:
    fontFamily: "Jost, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 300
    letterSpacing: "-0.01em"
rounded:
  xs: "6px"
  sm: "10px"
  md: "12px"
  lg: "14px"
  xl: "20px"
  full: "9999px"
spacing:
  hairline: "1px"
  control-x: "12px"
  canvas-inset: "12px"
  gutter: "20px"
  gutter-wide: "32px"
  section: "96px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "#3a413e"
    textColor: "{colors.sheet}"
  button-accent:
    backgroundColor: "{colors.wood}"
    textColor: "{colors.night}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 20px"
    height: "48px"
  button-accent-hover:
    backgroundColor: "#bd916f"
  button:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "36px"
  button-hover:
    backgroundColor: "{colors.wash}"
  button-band:
    backgroundColor: "transparent"
    textColor: "{colors.band-text}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "36px"
  field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 10px"
    height: "36px"
  segment:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "0 10px"
    height: "32px"
  segment-pressed:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
  tool:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    size: "40px"
  tool-pressed:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
  float:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.lg}"
  veil:
    backgroundColor: "rgba(251, 249, 245, 0.88)"
    rounded: "{rounded.lg}"
  chip:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 10px"
    height: "28px"
  action-menu:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.lg}"
    padding: "6px"
  arrangement-switch:
    backgroundColor: "{colors.night-raised}"
    textColor: "{colors.band-muted}"
    typography: "{typography.section-title}"
    rounded: "{rounded.full}"
    height: "48px"
  arrangement-switch-thumb:
    backgroundColor: "{colors.band-text}"
    textColor: "{colors.night}"
  status-badge-conflict:
    backgroundColor: "{colors.conflict-wash}"
    textColor: "{colors.conflict}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  status-badge-caution:
    backgroundColor: "{colors.caution-wash}"
    textColor: "{colors.caution}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  status-badge-valid:
    backgroundColor: "{colors.valid-wash}"
    textColor: "{colors.valid}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
---

# Design System: RoomFit AI

## Overview

**Creative North Star: "Architectural Cinema"**

The room is the interface. RoomFit is staged the way an architect presents a model: the room stands lit in the middle of a quiet limestone stage, and everything you operate floats above it on porcelain panels with soft, long shadows. On the landing page the stage goes dark (deep graphite, the night stage) so the lit room carries the first viewport on its own. In the studio the canvas fills the window and the tools gather at its edges: a tool rail on one side, the details dock on the other, a view dock at the bottom, and a selection bar that rises over the piece you picked.

The interface stays calm and measured. Colour arrives as the five brief colours (porcelain, limestone, graphite, oak, sage), laid as fields, never as gradients on text or decoration. Depth comes from shadow, not borders. The plan and the 3D view share one material language (plaster, oak, linen, wood grain, fabric weave) so a piece looks like itself in both. A problem is never hidden: where a piece cannot stand, the plan leaves a hatched, tagged empty slot naming the measured reason, and the piece is tinted in 3D.

Motion is a camera move or a slide. Panels rise 6 px and fade in; drawers slide in from their edge; furniture glides to a new arrangement. Everything uses an exponential ease-out, nothing bounces, and every move becomes instant when reduced motion is asked for.

**Key Characteristics:**
- Five brief colours: Porcelain #F5F1EA, Limestone #D9C8B0, Deep Graphite #292E2C, Natural Oak #AD805F, Muted Sage #748F82.
- The canvas first: the room fills the window, controls float at its edges, nothing permanent sits on top of it.
- Elevation by shadow: resting panels lift a little (`raise`), things above the work lift more (`float`).
- Light Jost display lettering for titles; Mona Sans for everything a person reads or operates.
- Rounded but architectural corners: 6 px controls, 10 px cards, 14 px floating panels, pills for chips, badges and the arrangement switch.
- Status colours reserved for status and always paired with an icon.

## Colors

Porcelain and limestone grounds, graphite ink and pressed tools, oak for the warm call to action and the furniture, sage for selection and focus, with three reserved status colours.

### Primary
- **Deep Graphite** (#292e2c, `ink` and `band`): body text, primary buttons, pressed tools on the rail and dock, tooltips, the room outline on plans.
- **Sage Ink** (#47604f, `accent`): focus rings, selection, links, caret, the 3D highlight on a selected piece. Muted Sage deepened so it reads as text at 4.5:1.

### Secondary
- **Natural Oak** (#ad805f, `wood`): the warm call to action (`btn-accent`: oak ground, graphite lettering), large numerals on the landing page, doors on the plan and in 3D, text selection. Fills and large text only.
- **Oak Ink** (#7a5539, `wood-ink`): oak-toned small text and icons.
- **Oak Wash** (#f2e8dc, `wood-wash`): quiet oak-tinted fills.

### Tertiary
- **Muted Sage** (#748f82, `olive` and `seam`): measured lines, sage fills. Fills and large text only.
- **Sage Wash** (#e2eae4, `accent-wash`): selected rows and quiet selection fills.

### Neutral
- **Porcelain** (#f5f1ea, `paper`): the page ground; also `band-text`, the lettering on graphite.
- **Sheet** (#fbf9f5, `sheet`): floating panels, cards, inputs and plan paper.
- **Wash** (#eee8de, `wash`): hover, quiet fills, segment tracks.
- **Line** (#e0d6c7, `line`): hairlines and dividers inside panels.
- **Limestone** (#d9c8b0, `straw`; #e8dccb, `straw-light`): the floor field on plans and quiet limestone sections.
- **Stage** (#ddd4c5, `stage`): the ground the studio canvas stands on, a step darker than the panels so porcelain and plan paper lift off it; the 3D background in light is #e2dacd. In the studio sage marks the open drawer's tab, and the one oak action is Show layout options.
- **Muted** (#5b615d, `muted`): secondary text, labels, wall dimensions.
- **Band Muted** (#c2bbaf, `band-muted`): secondary text on graphite.

### The night stage
- **Night** (#1d2120, `night`): the landing page's stage; the 3D background there is #232826.
- **Night Raised** (#2a2f2d) and **Night Line** (#3b413e): the arrangement switch and rings on the night stage.
- **Night Muted** (#aaa497): quiet text on the night stage.
- **Conflict Glow** (#f0a08b) and **Caution Glow** (#e7c27e): the same status meanings read on graphite, lifted to stay legible.

### Status (reserved)
- **Conflict** (#a3361f on #f6e3dc): collisions and failed checks; the hatched empty slot and its tag.
- **Hairline drawings** (class `hairline`): empty states are isometric line drawings in one stroke at four weights, plates filled with the ground, sage for the single highlight. The empty gallery shows a bare room whose footprint follows the pointer. Generated from a Hairline figure; edit the figure, not the geometry file.
- **Conflict in 3D** (#c4553a, `conflict-3d`): a conflicted piece keeps its own finish, tinted a fifth of the way toward this colour, with an outline in it, its problem regions hatched on the floor and a graphite tag above it giving the reason, as on the plan. Doors and obstacles are still drawn in it.
- **Caution** (#8a5a00 on #f5ead3): partly checked or estimated.
- **Valid** (#2e6b45 on #e1eee5): passed all checks.

### Named Rules
**The Five Colours Rule.** Interface fields use only the five brief colours and their derived tints and inks. No gradient text, no neon, no off-palette accents. The one gradient is the skeleton's loading shimmer.

**The Reserved Status Rule.** Conflict, caution and valid colours appear only to report a check result, and never without their icon. Colour alone never carries status.

**The Real Finish Rule.** Catalogue finishes (a blue-grey chair, walnut, olive wool) are the user's real furniture colours and sit outside the palette. On plans they are lifted toward plan paper until the ink label on them reads at 4.5:1.

## Typography

**Display Font:** Jost, light (300), with ui-sans-serif, system-ui
**Body Font:** Mona Sans with its width axis (with ui-sans-serif, system-ui)

**Character:** Light, tightly set Jost reads like the title block of an architectural drawing, kept for page titles and large numerals. Mona Sans is a clear grotesk with good figures for measurements, used for every control, label and sentence.

### Hierarchy
- **Display** (300, 3.25rem rising to 5.75rem at 2xl, line-height 1, -0.03em, balanced wrap): the landing headline only ("Your space. Reimagined.").
- **Headline** (300, 2.25rem to 3rem; page titles at 2.75rem rising to 3rem): section titles, page titles, large oak numerals.
- **Title** (600, 1.125rem): step and card headings.
- **Body Lead** (400, 1.125rem, muted): the paragraph under a headline.
- **Body** (400, 1rem, line-height 1.5, max 65ch, pretty wrap): prose.
- **Section title** (600, 0.875rem, ink): a panel section's own heading; it is the heading, never a label above one.
- **Control** (500, 0.875rem): buttons, fields, navigation, menu items.
- **Label** (500, 0.75rem, muted): field labels, dimension terms, segment text (600).
- **Floor:** sentences, labels and plan lettering are never under 12 px on screen; plan lettering is sized from the plan's rendered size to stay there. The one exception is the short word printed under a rail or dock icon (10.5 to 11 px), which repeats the tool's accessible name and tooltip.

### Named Rules
**The Display For Titles Rule.** Jost is for page titles, marketing headings, numerals and the wordmark. Never for controls, data, tables or plan labels.

**The Aligned Figures Rule.** Tabular figures (`figures`) on plans, tables, inputs and outputs, where numbers line up. Not in prose.

## Layout

**The studio** is canvas first. The plan or 3D view fills the window under a single header (two rows below 1024 px). Floating over the canvas edges: the tool rail (Select, Furniture, Room, door, window, walls, Arrange), the details dock (a vertical strip of tabs with a drawer beside it, opened only when asked), the view dock at the bottom (Plan / 3D / Split, zoom, units), and the selection bar, which rises over the canvas when a piece is selected. Below 1024 px the same parts stack in task order: canvas, tools, detail tabs, then the open drawer.

**The landing page** opens on the night stage: the wordmark and navigation float at its top edge; the copy column (headline, line, Start designing in oak, Explore demo) sits beside the interactive 3D sample room, which takes nine fourteenths of the width from 1024 px. Explore demo collapses the copy column and gives the stage the whole width. Sections below alternate porcelain, limestone and a closing night band, and each shows the product rather than describing it: the sample room drawn three times (walls, furniture, the conflict tagged) with the payoff largest, the room as it is beside Options A and B with their results, and the passing plan in the closing band.

**The rooms gallery** is a grid of plan tiles (one to four columns), each with a hover lift and an actions menu on its button or on right-click.

Content is contained at 80rem (`max-w-7xl`) with 20 px gutters rising to 32 px from 640 px. Sections breathe at 96 px vertical padding. Layouts use logical properties (`ps`, `pe`, `start`, `ms`) so right-to-left can follow.

Breakpoints are Tailwind's defaults: 640px, 768px, 1024px, 1280px, 1536px.

## Elevation & Depth

Panels float; the canvas rests. Depth is a graphite-tinted, offset, soft shadow, never a border.

### Shadow Vocabulary
- **Raise** (`0 1px 2px rgb(41 46 44 / 0.06), 0 10px 28px -14px rgb(41 46 44 / 0.28)`, class `float`): panels resting on the stage, such as the tool rail, the details dock, room cards and settings panels.
- **Float** (`0 2px 6px -2px rgb(41 46 44 / 0.12), 0 22px 48px -18px rgb(41 46 44 / 0.36)`, class `float-high`): things above the work, such as menus, popovers, dialogs, the command palette and the share panel.
- **Veil** (sheet at 88% with a 14 px backdrop blur, float shadow): only small controls sitting directly on the live canvas (the selection bar, the "Close demo" button). It is the only translucent surface.

### The 3D world
The 3D view renders with neutral tone mapping (exposure 0.92) under a room environment light, a warm hemisphere light (#fff9ef over #b8a990) and a warm directional sun (#fff0dc) casting soft shadows sized to the room, on the stage colour (#e2dacd light, #232826 night). Floors are oak boards, limestone or mats; walls are plaster with a bump map; furniture carries wood grain or a fabric weave and stands on a contact shadow. A Walk mode moves the camera at eye height and cannot pass through walls.

### Named Rules
**The Shadow-Not-Border Rule.** Floating surfaces separate by shadow. Hairlines appear only inside a panel, between its sections.

## Shapes

Rounded but architectural: 6 px on controls (buttons, fields, segments), 10 px on cards and large buttons, 12 px on inner panels, 14 px on floating panels, 20 px on the landing stage. Fully rounded pills belong to chips, status badges, the arrangement switch and the veil buttons on the stage. Plan strokes keep a constant screen width at any zoom; the room outline is a graphite line with mitred joins.

## Components

### Buttons
- **Shape:** 6 px corners, at least 36 px tall (48 px with `btn-lg`), 12 px side padding, icon and text 6 px apart.
- **Default:** sheet ground, line border, ink text; hover deepens the border and the ground to wash.
- **Primary:** graphite ground with sheet text; hover lifts to #3a413e.
- **Accent:** oak ground with graphite lettering, for the one warm call to action on a page (Start designing).
- **On graphite (`btn-band`):** transparent with a porcelain border at 25%; hover brings 60% and a faint wash.
- **Quiet / Icon:** no border or ground; icon buttons are 36 px square with a tooltip.
- **Disabled:** 45% opacity, not-allowed cursor, no hover change.

### Tools (rail and dock)
40 px square, 10 px corners, icon first; on wide screens the rail prints a short label under the icon. Pressed tools fill graphite with sheet icons. Every tool has an accessible name and a tooltip (shown on hover devices and on keyboard focus, never stuck on touch).

### Selection bar
A veil toolbar that rises over the canvas when one piece is selected: the piece's name and size, then turn left and right, back against the nearest wall, duplicate, lock (a toggle), details, and remove. Each action is one undo step, checked by the engine.

### Details dock
A vertical strip of tabs (WAI-ARIA tabs, arrow keys move) at the canvas edge with a drawer that opens beside it only when a tab is chosen. Panels stay mounted while hidden so half-typed fields survive.

### Action menu
A small WAI-ARIA menu (`ActionMenu`) on a float-high panel: opened under its button or at the pointer for a right-click, kept inside the window. Arrow keys, Home and End move; Escape closes and gives focus back; a click outside, Tab, scroll or resize closes it. Destructive entries ("Delete…") sit last, after a separator, in conflict ink.

### Steps
A guided ordered list (used for photos to a measured room): each step carries `data-state` done, next or later, the current one `aria-current="step"`, with the state also given as text for screen readers. Only the next step's action is primary.

### Status badges
A pill, wash ground of its tone, status ink text, 600 weight, always led by its icon. Tones: conflict, caution, valid and a neutral pending tone.

### Cards / Containers
14 px corners (`float`), sheet ground, raise shadow, no border. Room cards lift on hover. Settings panels are float panels; the delete-account panel carries a conflict border.

### Inputs / Fields
Sheet ground, 1 px line border, 6 px corners, 36 px tall, 10 px side padding, muted placeholder. Hover deepens the border; focus shows the global 2 px sage outline offset 2 px (porcelain on graphite); invalid fields turn the border conflict.

### Loading
Skeleton blocks with a slow shimmer in wash and sheet stand where content will appear; one status line says what is happening ("Preparing…").

### Arrangement switch (signature)
A three-part pill under the landing room (As it is / Option A / Option B) on night raised, with a porcelain thumb that slides under the pressed label (600 ms). The furniture glides to the new arrangement in 3D and on the plan inset (750 ms).

### Tagged empty slot (signature)
Where a piece conflicts, the plan draws its footprint as a dashed conflict outline over a 45-degree conflict hatch and hangs a tag with the piece's name and the measured reason ("needs 600 mm, 200 mm free"), kept inside the room.

### Motion
- **Ease:** `cubic-bezier(0.16, 1, 0.3, 1)` (`--ease-out-expo`) everywhere.
- **Rise** (220 ms: 6 px up and fade) for panels, menus and the selection bar; **drawer** (260 ms: 12 px from its edge) for drawers; **fade** (400 ms).
- **Glide:** layout previews 700 ms, sample furniture 750 ms, the switch thumb 600 ms.
- **State colour:** 150 ms on controls.
- **Reduced motion:** every animation and transition collapses to 0.01 ms under `prefers-reduced-motion: reduce` or `data-motion="reduce"` on the root (the Account preference).

## Do's and Don'ts

### Do:
- **Do** let the room fill the canvas and float the tools at its edges.
- **Do** separate floating panels by shadow, and keep translucency to small controls over the live canvas.
- **Do** keep one oak call to action per view; graphite for the other primary actions.
- **Do** show where a piece cannot stand as a hatched, tagged empty slot naming the measurement, and tint it in 3D.
- **Do** pair every status colour with its icon; use the glow tones on graphite.
- **Do** give every icon control an accessible name and a tooltip, and keep reading text at 12 px or more.
- **Do** make every move instant under reduced motion.

### Don't:
- **Don't** use gradient text, neon, glow effects or decorative blobs.
- **Don't** put a border and a shadow on the same floating panel.
- **Don't** use status colours for decoration or emphasis, or show status by colour alone.
- **Don't** bounce, overshoot or scale things in.
- **Don't** set controls, data, tables or plan labels in the display face.
- **Don't** add controls that look interactive but do nothing.
- **Don't** force catalogue finishes into the palette; they are the user's real colours.
