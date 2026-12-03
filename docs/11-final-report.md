# RoomFit product transformation: final report (2026-12-03)

The seven milestones of the transformation brief are built, tested and
committed locally under the owner's git identity. Nothing has been pushed,
deployed, bought or sent to a paid service. Details and test counts for each
milestone are in [docs/04-milestone-status.md](04-milestone-status.md).

## What changed

| Milestone | Result |
| --- | --- |
| M1 Direct editing | Furniture, doors and windows move, turn and resize with the pointer on the plan and in 3D, each drag one undo step. Quick checks while dragging; the full fit check on release. Shortcut sheet (?) |
| M2 Rooms of any shape | A room is any simple polygon: niches, alcoves, angled walls. Drawn and reshaped in the room builder, on the new-room page and in the studio. Doors, windows and furniture follow the walls, and nothing is dropped silently. Saved rooms stay valid |
| M3 Smarter design | Pieces know what they are for (bed, bedside table, desk…). The layout generator scores designer rules and offers Space optimised, Functional and Balanced layouts. New furniture is placed with the smallest change first; a full rearrangement is marked disruptive and needs confirming. Benchmarks in CI ([docs/08](08-design-scoring.md)) |
| M4 Visual redesign | Its own look ("Tatami Module", [DESIGN.md](../DESIGN.md)), real 3D materials and light, camera presets and a first-person walk that can't pass through walls |
| M5 3D furniture | A saved piece can have a 3D model: an uploaded GLB (checked thoroughly) or one built from choices. Making one from a photo is built behind Meshy, switched off ([docs/09](09-image-to-3d.md)) |
| M6 Rooms from photos | Photos checked for blur and wall coverage, shown beside the builder, used for colours and for straightened floor and wall textures in 3D. Every room says whether its size is estimated, scaled from one wall or measured, and the fit check enforces it. A room suggestion from photos is built behind a vision model, switched off ([docs/10](10-photo-to-room.md)) |
| M7 Production quality | Pillow patched (42 known vulnerabilities) and dependency audits in CI, keyboard paths for room editing, an automated accessibility check on eight screens, paid-service spend in the admin view, old jobs pruned, deployment docs current ([docs/07](07-deployment.md)) |

## Walking through it

All of this was checked in the browser on the test sample room, without
saving, at desktop, tablet (768 px) and phone (375 px) widths with no sideways
scrolling. Each step also has an automated test, end-to-end against the
production build unless noted:

1. Draw an irregular room and cut a niche with the mouse or keyboard
   (`room-builder.spec.ts`).
2. Drag a door and a window onto walls (`direct-editing.spec.ts`).
3. Drag and turn furniture on the plan and in 3D (`direct-editing.spec.ts`).
4. Ask the assistant to add a wardrobe with the smallest change: the brief's
   example adds it in front of the bed and moves nothing (backend,
   `tests/agent/test_place_tool.py`). Asking, reviewing and applying a
   suggestion runs end to end against a recorded model (`assistant.spec.ts`).
5. Compare the three layouts (`layouts.spec.ts`).
6. Give a piece a 3D model by uploading a GLB or with the builder
   (`models.spec.ts`).
7. Start a room from photos: scale it from one wall, take colours and a floor
   texture from a photo, open a test suggestion (`photoroom.spec.ts`).
8. Walk through a room in first person, stopping at the walls
   (`landing.spec.ts`).

## Waiting on the owner

Nothing below happens without your approval.

1. **Room suggestions from photos** (Anthropic vision): about 14 cents at most
   per suggestion of six photos. Needs a key, ideally with its own spend
   limit, and `ROOMFIT_ROOM_VISION_MONTHLY_CAP_CENTS`.
2. **3D models from photos** (Meshy): needs a paid account, a key with a
   credit limit, and the caps (docs/09 has the price per model).
3. **One or two real rooms**, photographed and then measured with a tape, so
   the comparison tool (`scripts/compare_rooms.py`) can say how accurate photo
   tracing is. No accuracy is claimed until then.
4. **Pushing and deploying.** The commits are local. `docs/07` lists the free
   hosting setup and what to do before inviting people (privacy page details,
   processor agreements, backups, monitoring).

## Known limits

- No accuracy figure for rooms from photos, and no real paid generation has
  run. Both adapters are tested against recorded responses only.
- Share links see catalog furniture instead of uploaded models, and a
  texture's average colour instead of the texture. Duplicated rooms show the
  colour too.
- Fit checks use each piece's measured box, not its model's shape.
- Performance was measured on a fast desktop with a slowed CPU, not on a phone
  or a weak GPU. Furniture is not instanced; rooms up to 60 pieces stay under
  16.7 ms per frame at p95.
- Accessibility is checked by axe's automated rules and keyboard tests, not by
  screen reader users. The 3D gizmo has no keyboard path of its own; the plan
  and inspector do the same job.
- Rate limits are off in the end-to-end run, which comes from one address.
  They stay on everywhere else, and the API refuses to serve the public
  without them.
- Changes to test safeguards, each called out in docs/04: the route safeguard
  list in `tests/api/test_auth.py` was extended (M6), canonical test scenes
  gained the new optional fields (M5, M6), and the end-to-end API runs without
  rate limits (M6). No check was removed or loosened.
