---
version: 1
slug: "apps-web-src-features-studio-studio-tsx"
primary_target: "apps/web/src/features/studio/Studio.tsx"
related_targets: ["apps/web/src/features/roombuilder/RoomBuilder.tsx","apps/web/src/features/catalog/CatalogBrowser.tsx","apps/web/src/features/layouts/LayoutComparison.tsx"]
---

# Studio

Scope: the room editor (`/studio/[projectId]`), with the room builder, catalog, inspector, suggestions and layout options inside it. Visitor mode: Operate.
Audience and job: a person furnishing their own room, on a laptop, placing real pieces and checking that doors open and there is a way to walk. Task: draw the room, add doors and windows, add furniture, move and turn it, review suggestions, save.
Constraints: the engine decides fit; previews never change the room until approved; every drag is one undo step; all existing panels stay reachable; keyboard paths and accessible names kept.

## Direction contract

THESIS: The room is the interface. The canvas fills the screen and tools come to the room, refusing the three-column dashboard of permanent forms around a small viewport.

OWN-WORLD: The room sits on a softly lit limestone stage. Porcelain panels float above it with soft graphite-tinted shadows and 14 px corners; controls are 8 px, compact, icon first with tooltips. Graphite for pressed tools and primary actions, sage for selection, oak for furniture and the warm accent, status colours only for check results with their icons.

STORY: The person sees their room at full size, picks a tool from the rail (furniture, room, door, window, walls, clearance, arrange), drags pieces directly, gets a floating action bar on selection, and opens details, fit or history only when they ask.

FIRST VIEWPORT: A slim top bar (back, room name, room status, fit chip, save state, undo, redo, share, save). Below it the canvas edge to edge: a vertical tool rail floating at the left, a docked tab strip at the right that opens the inspector drawer, a floating dock centred at the bottom with Plan / Split / 3D, snap, clearance and unit, and the selection bar centred at the top of the canvas when a piece is chosen.

FORM: seed: none (pinned) "THE ROOM IS THE INTERFACE"; "Top — Minimal toolbar"; "Left — Floating tool palette"; "Right — Contextual inspector"; "Bottom — Contextual controls".

Signature interaction: selecting a piece raises the floating action bar and its live dimensions; drawers slide in from their edge with exponential ease-out and the canvas resizes with them; layout previews glide furniture to the new arrangement.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
