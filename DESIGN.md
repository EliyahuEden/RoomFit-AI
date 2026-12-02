---
name: RoomFit AI
description: Know what fits. Make your space work.
colors:
  paper: "#f5f1e9"
  sheet: "#fcfaf5"
  wash: "#ece5da"
  line: "#d9ccbb"
  ink: "#303532"
  muted: "#5e625c"
  accent: "#55634a"
  accent-wash: "#e6eadf"
  olive: "#7d8b70"
  wood: "#a17c57"
  wood-ink: "#7a5a3a"
  wood-wash: "#efe5d8"
  band: "#303532"
  band-text: "#f5f1e9"
  band-muted: "#c9c1b3"
  straw: "#d9ccbb"
  straw-light: "#e6dccd"
  seam: "#7d8b70"
  conflict: "#a3361f"
  conflict-wash: "#f6e3dc"
  conflict-3d: "#c4553a"
  caution: "#8a5a00"
  caution-wash: "#f5ead3"
  valid: "#2e6b45"
  valid-wash: "#e1eee5"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3.3rem"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 125"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.75rem"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 125"
  title:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.556
  body-lead:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.556
  body:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  section-title:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.429
  control:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.429
  label:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.333
  wordmark:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 125"
rounded:
  xs: "2px"
  sm: "4px"
  full: "9999px"
spacing:
  hairline: "1px"
  lattice: "3px"
  joint: "4px"
  seam: "10px"
  control-x: "12px"
  gutter: "20px"
  gutter-wide: "32px"
  section: "80px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.sheet}"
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
    backgroundColor: "{colors.band}"
    textColor: "{colors.band-text}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 12px"
    height: "36px"
  button-paper:
    backgroundColor: "{colors.band-text}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 24px"
    height: "48px"
  button-paper-hover:
    backgroundColor: "{colors.straw}"
  field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xs}"
    padding: "0 10px"
    height: "36px"
  segment:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "0 10px"
    height: "32px"
  segment-pressed:
    backgroundColor: "{colors.band}"
    textColor: "{colors.band-text}"
  surface:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.sm}"
  band:
    backgroundColor: "{colors.band}"
    textColor: "{colors.band-text}"
  arrangement-track:
    backgroundColor: "{colors.straw-light}"
    textColor: "{colors.ink}"
    typography: "{typography.section-title}"
    height: "44px"
  arrangement-track-panel:
    backgroundColor: "{colors.band}"
    textColor: "{colors.band-text}"
  status-badge-conflict:
    backgroundColor: "{colors.conflict-wash}"
    textColor: "{colors.conflict}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
---

# Design System: RoomFit AI

## Overview

**Creative North Star: "Tatami Module"**

A room is a count of modules. RoomFit is built the way a mat-sized house is planned: a 1:2 module lattice of ivory paper panes joined by fine pale-wood frame lines, sandstone straw floors with olive seams at every mat, and charcoal mat-edge bands as the identity rail that runs from the header through each section joint to the closing field. It is a proportion system, not a costume: grid, lattice, bands and mats, never motifs or themed decoration. The world was chosen in a direction roll (seed `0d20a9630474e09b`) and is bound to the owner's Stone & Wood palette.

The interface is calm, measured and dense where measurements live. Colour arrives as whole fields of the five brief colours, never as gradients or glass. The plan and the 3D view share one material language (straw mats, oak, plaster, wood grain, fabric weave) so a piece looks like itself in both. Absence is information: where a piece cannot stand, the plan leaves a hatched, tagged empty slot naming the measured reason instead of hiding the problem.

Motion is a sliding screen. Panels and furniture slide along tracks with an exponential ease-out; nothing pops, scales in or bounces, and every slide becomes instant when reduced motion is asked for.

**Key Characteristics:**
- Five brief colours (ivory, sandstone, wood, charcoal, olive) laid as whole fields.
- A mat module of 1800 x 900 mm (1:2) drawn on plans and in 3D in running rows, half a mat offset.
- Charcoal bands as the portable identity rail: header, section joints, pressed controls, the closing field.
- Wide Archivo display lettering for titles; Schibsted Grotesk for everything a person reads or operates.
- Square-edged module corners; pills only for status badges.
- Status colours reserved for status and always paired with an icon.

## Colors

Stone & Wood: warm ivory paper and sandstone straw, pale wood frames, charcoal ink and bands, olive seams, with three reserved status colours.

### Primary
- **Charcoal Mat-Edge** (#303532, `ink` and `band`): body text, primary actions, the band behind the header, section joints and closing field, the pressed state of segments and the arrangement track's sliding panel. The room outline on plans is drawn in it.
- **Olive Ink** (#55634a, `accent`): focus rings, selection, links, caret, the hover state of the primary button and the 3D highlight on a selected piece. The olive brief colour deepened so it reads as text at 4.5:1.

### Secondary
- **Pale Wood** (#a17c57, `wood`): the lattice frame lines (the 3px gaps between hero panes), large step numerals, doors on the plan and in 3D, the wood square at the centre of the wordmark. Fills and large text only.
- **Wood Ink** (#7a5a3a, `wood-ink`): wood-toned small text and icons where wood must read at text size.
- **Wood Wash** (#efe5d8, `wood-wash`): quiet wood-tinted fills.

### Tertiary
- **Olive Seam** (#7d8b70, `olive` and `seam`): the binding between mats on floors, the 10px seam bands on straw step panels, and the olive cloth edge in the 3D mat texture. Fills and large text only.
- **Olive Wash** (#e6eadf, `accent-wash`): text selection and selected-row fills.

### Neutral
- **Warm Ivory** (#f5f1e9, `paper`): the page ground; also `band-text`, the lettering on charcoal bands.
- **Sheet** (#fcfaf5, `sheet`): panels, cards, inputs and plan paper.
- **Wash** (#ece5da, `wash`): hover and quiet fills.
- **Sandstone** (#d9ccbb, `line` and `straw`): borders and dividers in the interface; the straw floor field on plans and the mat base colour in 3D.
- **Light Straw** (#e6dccd, `straw-light`): straw panels (steps, the layouts section, the arrangement track's ground).
- **Muted** (#5e625c, `muted`): secondary text, labels, wall dimensions on plans.
- **Band Muted** (#c9c1b3, `band-muted`): secondary text and links on the charcoal band.

### Status (reserved)
- **Conflict** (#a3361f on #f6e3dc): collisions and failed checks; the hatched empty slot and its tag.
- **Conflict in 3D** (#c4553a, `conflict-3d`): tints a conflicted piece, door or obstacle in the 3D view. A documented adaptation: a problem is never hidden, so status colour is allowed into the 3D world.
- **Caution** (#8a5a00 on #f5ead3): partly checked or estimated.
- **Valid** (#2e6b45 on #e1eee5): passed all checks.

### Named Rules
**The Five Fields Rule.** The interface and the world's fields use only the five brief colours and their derived tints and inks, as flat fields. No gradients, no glass, no off-palette accents.

**The Reserved Status Rule.** Conflict, caution and valid colours appear only to report a check result, and never without their icon (conflict, caution, check). Colour alone never carries status.

**The Real Finish Rule.** Catalogue finishes (a blue-grey chair, walnut, olive wool) are the user's real furniture colours and sit outside the five-colour discipline. On plans they are lifted toward plan paper until the ink label on them reads at 4.5:1.

## Typography

**Display Font:** Archivo with the width axis at 125 (with ui-sans-serif, system-ui)
**Body Font:** Schibsted Grotesk (with ui-sans-serif, system-ui)

**Character:** Wide, tightly tracked Archivo reads like the lettering on a measured plan and is kept for titles. Schibsted Grotesk is a precise grotesk with clear figures for measurements, used for every control, label and sentence.

### Hierarchy
- **Display** (600, 2.5rem rising to 3.4rem at sm, 2.9rem at lg and 3.3rem at xl, line-height 1.02, -0.02em, wdth 125, balanced wrap): the page headline only.
- **Headline** (600, 1.875rem rising to 2.75rem at sm; the closing band uses 3rem; same settings as Display): section titles and the large step numerals in wood.
- **Title** (600, 1.125rem): step and card headings.
- **Body Lead** (400, 1.125rem, muted, max 34rem): the paragraph under the headline.
- **Body** (400, 1rem, line-height 1.5, max 65ch via `max-prose`, pretty wrap): prose.
- **Section title** (600, 0.875rem, ink): a panel section's own heading; it is the heading, never a label above one.
- **Control** (500, 0.875rem): buttons, fields, navigation.
- **Label** (500, 0.75rem, muted): field labels, dimension terms, segment text (600).

### Named Rules
**The Wide For Titles Rule.** Archivo is for page titles, marketing headings, numerals and the wordmark. Never for controls, data, tables or plan labels.

**The Aligned Figures Rule.** Tabular figures on plans, tables, inputs and outputs, where numbers line up. Not in prose, where this face would space its punctuation like digits.

## Layout

The landing page is a lattice: a wood-coloured grid whose 3px gaps are the frame lines between paper panes. The hero splits one third (headline pane) to two thirds (the sample room) from 1024px; below that it stacks. Each section ends on a 4px charcoal joint (`border-b-4 border-band`), and the "What it checks" section on a 4px wood joint. Step panels carry 10px olive seams top and bottom and sit in a charcoal grid with 2px joints.

Content is contained at 80rem (`max-w-7xl`) on the landing page and 72rem (`max-w-6xl`) in the app header, with 20px side gutters rising to 32px from 640px. Sections breathe at 80px vertical padding; the hero pane at 48px, 64px from 1024px. Inner grids join with 1px gaps so data cells read as one ruled table.

The module grid scales, it does not reflow: the sample plan keeps its 9:8 aspect on narrow screens, and the 3D view loads there only when asked for ("See it in 3D"). Layouts use logical properties (`ps`, `pe`, `start`, `ms`) so right-to-left can follow.

Breakpoints are Tailwind's defaults: 640px, 768px, 1024px, 1280px.

## Elevation & Depth

Flat by default. Depth comes from the lattice (frame gaps between panes), charcoal joints and the difference between paper, sheet and straw fields. One shadow exists, for things that float above the plan: dialogs, the command palette, popovers, plan toolbars and notices, and a room card on hover.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 8px 24px -12px rgb(48 53 50 / 0.28), 0 2px 6px -2px rgb(48 53 50 / 0.12)`): floating layers only, never resting panels.

### The 3D world
The 3D view renders with neutral tone mapping (exposure 0.92) under a room environment light, a warm hemisphere light (#fff9ef over #b8a990) and a warm directional sun (#fff0dc), on a pale stone background (#ebe6db). Floors are procedural straw mats (1800 x 900 mm, olive-bound edges, running rows) or oak boards (180 mm); walls are plaster with a bump map; furniture carries wood grain or a fabric weave. A Walk mode moves the camera at eye height and cannot pass through walls.

### Named Rules
**The Flat-At-Rest Rule.** Resting surfaces never cast shadows. The float shadow is earned by a layer that sits above the work.

## Shapes

Square-edged module corners: 2px on controls (buttons, fields, segments, nav items) and 4px on cards, panels and dialogs. Bands, lattice panes, step panels and the arrangement track have no radius at all. Fully rounded pills belong to status badges. Borders are 1px sandstone in the interface; heavier rules (2px, 4px, 10px) are charcoal, wood or olive and mark structure. Plan strokes keep a constant screen width at any zoom; the room outline is a 7-unit charcoal line with mitred joins.

The wordmark is a square room laid with four 1:2 mats turning around a square wood module, drawn with mitred edges.

## Components

### Buttons
Square, quiet and firm.
- **Shape:** gently squared (2px), at least 36px tall, 12px side padding, icon and text 6px apart.
- **Default:** sheet ground, sandstone border, ink text; hover deepens the border to muted and the ground to wash.
- **Primary:** charcoal ground and border with sheet text; hover and active turn it olive ink.
- **On the band:** transparent with an ivory border at 40%; hover brings the full border and a 10% ivory wash.
- **Paper:** ivory on the band, ink text, hover to straw. The closing call to action uses it at 48px tall with 24px padding and 1rem text.
- **Quiet / Icon:** no border or ground; icon buttons are 36px square.
- **Disabled:** 45% opacity, not-allowed cursor, no hover change.
- **Transitions:** colour only, 150ms.

### Status badges
- **Style:** a pill (the only one), wash ground, status ink text, 600 weight, always led by its icon (14px small, 16px medium).
- **Tones:** conflict, caution, valid (ok) and a neutral pending tone in wash and muted.

### Cards / Containers
- **Corner Style:** 4px.
- **Background:** sheet.
- **Border:** 1px sandstone.
- **Shadow Strategy:** none at rest; float on hover for room cards, always for dialogs and popovers.

### Inputs / Fields
- **Style:** sheet ground, 1px sandstone border, 2px corners, 36px tall, 10px side padding, muted placeholder.
- **Hover:** border deepens to muted.
- **Focus:** the global 2px olive ink outline, offset 2px (ivory on the band).
- **Error:** border turns conflict when the field is marked invalid.

### Navigation
- **Band header:** the charcoal band carries the wordmark and navigation. Links are band-muted, 14px; hover brings band text. In the app header the current page gets a 12% ivory ground and 2px corners.

### Segments
- **Style:** 32px tall, 12px text at 600, muted; hover to ink.
- **Pressed:** the charcoal band fills it with ivory text.

### Arrangement Track (signature)
A three-part sliding screen under the sample plan (As it is / Option A / Option B): a 2px charcoal frame around a light straw ground, 44px tall, with a charcoal panel that slides beneath the pressed label (600ms). The pressed label turns ivory as the panel arrives (300ms colour). The furniture on the plan glides to the new arrangement in step (750ms), and the 3D view follows.

### Tagged Empty Slot (signature)
Where a piece conflicts, the plan draws its footprint as a dashed conflict outline over a 45-degree conflict hatch, and hangs a tag with the piece's name and the measured reason ("needs 600 mm, 200 mm free"), kept inside the room.

### Motion
- **Slide ease:** `cubic-bezier(0.16, 1, 0.3, 1)`, exponential ease-out, for the track panel (600ms) and sample furniture (750ms).
- **State colour:** 150ms on controls; 200ms for a card's shadow.
- **Reduced motion:** every animation and transition collapses to 0.01ms under `prefers-reduced-motion: reduce` or `data-motion="reduce"` on the root (the Account preference); the track and furniture then move instantly.

## Do's and Don'ts

### Do:
- **Do** lay colour as whole fields of ivory, sandstone, wood, charcoal and olive.
- **Do** carry the charcoal band as the identity rail: header, section joints (4px), pressed states, the closing field.
- **Do** draw floors on the 1800 x 900 mm mat module in running rows, half a mat offset, with olive seams, on plans and in 3D alike.
- **Do** show where a piece cannot stand as a hatched, tagged empty slot naming the measurement.
- **Do** pair every status colour with its icon, and tint a conflicted piece in 3D (#c4553a) so a problem is never hidden.
- **Do** slide things along tracks with `cubic-bezier(0.16, 1, 0.3, 1)` and make the slide instant under reduced motion.
- **Do** keep corners at 2px for controls and 4px for cards.
- **Do** set titles in Archivo at width 125, 600 weight, -0.02em; set everything operable in Schibsted Grotesk.

### Don't:
- **Don't** use gradients, glass or blur effects; the world is flat paper, straw and wood.
- **Don't** use status colours for decoration or emphasis, or show status by colour alone.
- **Don't** pop, scale in or bounce anything.
- **Don't** round controls or panels into pills; pills are for status badges.
- **Don't** set controls, data, tables or plan labels in the wide display face.
- **Don't** put a shadow on a resting panel.
- **Don't** turn the mat module into decoration: no motifs, characters or themed ornament; it stays a proportion system.
- **Don't** force catalogue finishes into the five-colour palette; they are the user's real colours.
