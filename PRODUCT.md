# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People furnishing their own home: renters and homeowners, mostly not design
experts. They want to know whether real furniture (pieces they own, or are about
to buy) fits a real, measured room before they buy, move or carry anything. They
use it on a laptop when planning, and on a phone to look at a plan or check a
size in a shop.

## Product Purpose

RoomFit AI lets someone draw their room to measure, place their actual furniture
in 2D and 3D, and get a trustworthy answer to "does this fit, and can I still use
it?": doors open, wardrobes open, there is a way to walk. Success is a person
confidently buying, keeping or rearranging furniture because the plan told them
the truth.

## Positioning

"Know what fits. Make your space work." A deterministic geometry engine, not a
guess or a picture, decides what fits, using the person's own measurements.
Layout options and the assistant only ever propose changes; the engine checks
them and the person approves them. Every claim is measured, and anything not
measured is labelled as estimated.

## Operating Context

- Rooms of any shape, drawn with a room builder; doors, windows and fixed
  obstacles placed on walls.
- Furniture from a generic catalogue, the person's own furniture library, or
  added by measurement.
- Suggestions (layout options, the assistant) are reviewed before/after and
  applied only on approval; every change can be undone.
- Sharing read-only links, a printable plan sheet, revision history.

## Capabilities and Constraints

- Sizes and positions are in millimetres internally; shown in cm, m or mm.
- The fit engine uses simplified models (documented in docs/02-architecture.md).
- The assistant is off by default and costs money per run; paid AI features
  (image-to-3D furniture, photo-to-room estimation) require the owner's approval
  before any paid use.
- Not deployed publicly yet.

## Brand Commitments

- Name: RoomFit AI. Line: "Know what fits. Make your space work."
- Palette (owner's brief, binding): Architectural Cinema: Porcelain #F5F1EA,
  Limestone #D9C8B0, Deep Graphite #292E2C, Natural Oak #AD805F, Muted Sage
  #748F82. It replaced the earlier Stone & Wood palette in December 2026.
- Landing copy (owner's brief, binding): "Your space. Reimagined." and
  "Design it. See it. Make it fit.", with Start designing and Explore demo.
- Logo mark, fonts and tone are otherwise open.

## Evidence on Hand

- No customers, testimonials, press or usage numbers exist. Do not invent any.
- Real demonstrations: the sample rooms and layouts in
  apps/web/src/features/landing/samples.json, and the app itself.

## Product Principles

1. The truth about fit comes first: never imply something fits that the engine
   has not checked.
2. The person stays in charge: suggestions are previews until approved, and the
   smallest change wins.
3. Measured beats assumed: show what was measured and label what was estimated.
4. Direct and calm: edit by pointing and dragging, explain in plain words.

## Accessibility & Inclusion

Keyboard equivalents for pointer actions, reduced-motion support (existing
`data-motion` switch), WCAG AA contrast. Hebrew and right-to-left are planned
later; layouts should keep using logical CSS properties.
