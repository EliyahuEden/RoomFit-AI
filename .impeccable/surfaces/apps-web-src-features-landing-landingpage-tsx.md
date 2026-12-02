---
version: 1
slug: "apps-web-src-features-landing-landingpage-tsx"
primary_target: "apps/web/src/features/landing/LandingPage.tsx"
related_targets: ["apps/web/src/features/landing/SampleRoom.tsx"]
---

# Landing page

Scope: the signed-out welcome page (`/`). Visitor mode: Persuade.
Audience and job: people furnishing their own home who want to know whether real furniture fits a measured room. Action: start a room (sign in, then New room). Proof: the live sample room with real engine results and real layout options (samples.json); no customers, numbers or testimonials exist.
Constraints: Stone & Wood palette only; never claim a fit the engine did not check; reduced motion respected.

## Direction contract

THESIS: A room is a count of modules. The page is built on a mat-proportioned 1:2 module lattice, the way a mat-sized house is planned, and the sample room sits on that lattice as a working plan. It refuses the category default of a headline beside a glossy render with a row of feature cards.

OWN-WORLD: Ivory paper panels in a fine pale-wood lattice; sandstone straw floor fields with olive seams at every mat module; charcoal mat-edge bands as the identity rail (header, section joints, the closing field); pale wood for furniture and frames. Five brief colours as whole fields, no gradients, no glass. Display type Archivo set wide; UI and body Schibsted Grotesk.

STORY: The visitor sees their problem (a bed and wardrobe that do not work), slides to an engine-checked fix, sees it in 3D, learns exactly what is and is not checked, and starts their own room.

FIRST VIEWPORT: Charcoal band across the top with wordmark, "What it checks" and the sign-in action. Below, a lattice of two panes: left a paper pane with the headline "Know what fits before you move it.", one paragraph and the primary action; right, two-thirds width, the sample room on its mat grid with the 3D view beside or beneath it, and a sliding-panel track (As it is / Option A / Option B) under the plan. Where a piece does not fit, a tagged empty slot names the measured reason.

FORM: grounded candidate 7 of 7 (tatami-module room planning), seed:0d20a9630474e09b. Raises: absence is information (tagged empty slot); the charcoal band as a portable identity rail; the module grid scales, never reflows; total five-colour ink discipline; the walkthrough as a measured sequence along a sightline.

Signature interaction: the arrangement track slides like a sliding screen, and the furniture glides on the plan and in 3D to match. Motion grammar: things slide along tracks with exponential ease-out; nothing pops or bounces.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
