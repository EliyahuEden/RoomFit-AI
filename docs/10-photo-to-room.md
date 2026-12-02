# Photos to room: methods and what RoomFit does

Written 2026-12-02 for Transformation M6. **Nothing here has been bought or
called.** Stage B (a vision model that suggests the room) is built and switched
off. Turning it on needs the owner's approval, an API key and a spending cap.

## Two different things people mean by "a room from photos"

1. **An editable plan:** walls, corners, doors and windows, in millimetres,
   that the fit engine can check. This is what RoomFit needs. A plan is only as
   good as its measurements, and no method below measures walls to the
   centimetre from ordinary photos without a known size in the picture.
2. **A photo-real scan:** a mesh or a cloud of coloured points that *looks*
   like the room. It is useful for seeing the room. It is useless for fit
   unless someone turns it into walls and checks the scale.

RoomFit keeps these apart. Shape and appearance are scored separately (see
"Checking accuracy"), and a room's shape always carries a status that says how
it was obtained.

## Methods compared

| Method | Input | Gives a plan? | Scale | Cost and hosting | Fit for RoomFit |
| --- | --- | --- | --- | --- | --- |
| Room layout estimation (HorizonNet, LGT-Net and similar) | One panorama, or a few normal photos | Yes: a box-like outline with wall corners | No scale: needs one known length or the camera height | Open models, GPU to run; quality drops sharply on non-panorama phone photos and cluttered rooms | Good for a first guess of the corner count, not for sizes |
| Monocular depth (Depth Anything, Metric3D) | One photo | No, only depth per pixel | "Metric" models are often 5–20% off indoors | Open models, a GPU helps | A helper for other methods; not a plan alone |
| Multi-view reconstruction (COLMAP, structure from motion) | 20–200 overlapping photos | Not directly: a point cloud that someone traces | Unknown scale until a length is given | Free, CPU or GPU heavy, minutes to hours; fails on blank walls | Too demanding for "a few phone photos" |
| Photogrammetry apps | Many photos or video | A textured mesh | Often unscaled | Mostly paid apps | Photo-real look, still needs tracing |
| Gaussian splatting | Video or many photos | No: a photo-real view only | Unscaled | GPU training, minutes | Beautiful walkthroughs, no walls to check |
| Phone depth scans (LiDAR room capture) | An iPhone or iPad Pro with LiDAR | Yes, scaled, usually within a few cm | Measured by the sensor | Free on those devices; no web access to the sensor | The best source of a plan, but needs a native app; out of scope for the web app |
| General vision models (Claude, GPT and similar) | A few photos | A rough outline and guesses of doors and windows | Guessed from typical sizes | Paid per call, about $0.05–0.15 per room | Good at naming what is where; sizes are guesses |

### What this means

- **No free, local method turns a few phone photos into a measured plan.**
  Every route needs at least one real measurement for scale, and most need many
  more photos than people take.
- **Tracing is the honest free route.** The user knows the room. With the
  photos beside the builder and one measured wall, they can get a calibrated
  plan in minutes, then measure the rest.
- **Appearance can be taken from photos for real, locally.** The colours of
  walls and floor, and a flat, straightened patch of floor or wall texture,
  come straight from the pixels. That changes how the room looks, never what
  fits.

## What RoomFit does

### Stage A (free, built)

1. **Photos with checks.** Upload as before: metadata is removed, and the user
   gets notes on resolution, darkness, brightness and, new, **blur**. Each photo
   can be tagged with the walls it shows, and the room lists the walls with no
   photo yet (coverage).
2. **Trace the room** in the room builder with the photos beside it.
3. **Mark doors and windows** with the existing drag-and-drop tools.
4. **Scale from one measurement.** The user measures any one wall and types
   it in. The whole outline, doors, windows, furniture positions and fixed
   obstacles scale together. The room becomes **calibrated**.
5. **Pick wall and floor colours** from the photo's main colours, or by
   clicking a spot in a photo.
6. **Make a surface from a photo.** The user marks the four corners of a
   floor or wall patch in a photo and types its real width and height. RoomFit
   straightens it to a flat view (a perspective transform with Pillow, on our
   own server), blends its edges so it repeats without seams, and uses it as
   the floor or wall texture in 3D at its real size. This is real
   reconstruction of appearance, done locally.

### Stage B (paid, built, switched off)

A vision model looks at up to six photos and suggests:
- a rough outline
- the ceiling height
- doors and windows
- wall and floor colours

The suggestion opens in the room builder as an **estimated** room for the user
to correct. Anything that can't be placed (a door on a wall too short for it)
is listed, not dropped quietly.

- Providers: `disabled` (default); `fixture`, a labelled test suggestion for
  test environments only; and `anthropic`, the Claude API, tested against
  recorded responses only.
- Cost: priced from the model's token prices.
  - A call with six photos is capped before it is sent at its worst case,
    about 14 cents with `claude-opus-5-5` (one photo: about 10 cents).
  - The real cost is recorded afterwards.
  - Its own monthly cap and per-user monthly limit.

**What the owner would approve:**
- `ROOMFIT_ROOM_VISION_PROVIDER=anthropic`
- `ROOMFIT_ROOM_VISION_API_KEY`, ideally a key with its own spend limit in
  the provider's console
- `ROOMFIT_ROOM_VISION_MONTHLY_CAP_CENTS`
- `ROOMFIT_ROOM_VISION_USER_MONTHLY` (5 by default)

### Room status (`geometry_status`)

| Status | Meaning | What the checks say |
| --- | --- | --- |
| `estimated` | Guessed: traced from photos, a template, or suggested by Stage B | A warning on every check: the room's size is a guess |
| `calibrated` | Scaled from one measured wall; the rest follows the tracing | A warning: one wall is measured, the others aren't |
| `measured` | The user says every wall and the ceiling are measured | No warning |

It is an optional field of the room in scene schema 3. Older rooms without it
keep working: `size_estimated` still holds, and the two must agree. The
status is shown on the room panel, in the studio toolbar and on the projects
list.

## Checking accuracy

`roomfit/geometry/compare.py` (and `scripts/compare_rooms.py`) compares an
estimated room with a measured one. It scores the two parts separately.

**Shape:**
- floor area error
- overlap of the two outlines after the best alignment, as intersection over
  union
- each wall's length error, when the corner counts match
- how far each door or window is from where it should be

**Appearance:** the colour difference (CIE76 ΔE) of walls and floor.

**No accuracy is claimed yet.** To measure it, RoomFit needs one or two real
rooms, each photographed and then measured by tape. The comparison tool is
ready for them.

## Limits

- Photos never set sizes on their own. Calibration uses the user's measured
  length, and only the user can mark a room measured.
- A surface texture is a straightened patch. Strong lighting changes or
  furniture inside the marked area end up in the texture.
- Photos and surfaces are seen only by the owner and people invited to the
  room. Anyone viewing through a share link sees the surface's average colour
  instead of the texture.
- Duplicating a room copies its photos but not its surfaces. The copy shows
  each surface's average colour until a texture is made again.
- LiDAR scans and panoramas aren't supported. They would need a native app or
  an extra upload format.
