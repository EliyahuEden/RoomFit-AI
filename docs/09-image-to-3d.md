# Image to 3D furniture: providers and recommendation

Written 2026-12-02 for Transformation M5. **Nothing here has been bought or
called.** The paid adapter is built and switched off; turning it on needs the
owner's approval, an API key and a spending cap.

## What RoomFit needs from a 3D model

- A **GLB** (binary glTF 2.0) with embedded textures: the browser loads it with
  three's own `GLTFLoader`, no new package.
- **Looks only.** Fit is always checked on the width, depth and height the user
  confirms, never on the model's mesh. A generated model is stretched into that
  box; it can never make a piece look like it fits when it doesn't.
- Commercial use of the result, and no need to make the user's photo public.
- A clear failure when generation fails. A failed model is shown as failed; it
  is never replaced by a box and called generated.

## Options compared

Prices are from the providers' own pricing pages as read on 2026-12-02 and must
be checked again before any purchase.

| | Meshy (API v2) | Tripo (API) | TRELLIS.2 (self-host) | Hunyuan3D 2.1 (self-host) | TripoSR (self-host) |
| --- | --- | --- | --- | --- | --- |
| Cost per textured model | 30 credits (meshy-7.1, 2K texture); 15 on meshy-6-lite. Dollar price per credit is not published for the API: about $0.60 at the Pro plan's $20 for 1,000 credits | $0.30 ($0.20 untextured), pay as you go | GPU time only: a 24 GB NVIDIA GPU, Linux | GPU time only: 29 GB for shape and texture | GPU time only: about 6 GB |
| Failed generations | Not charged (credits refunded) | Not stated on the pages read | n/a | n/a | n/a |
| Licence of output | Commercial use and ownership on paid plans | Commercial use with API accounts (vendor blog; confirm in terms) | MIT | Tencent community licence: **excludes the EU, UK and South Korea**, separate licence above 1M monthly users | MIT |
| Photo sent as | Base64 data URI in the request body: no public link to the photo needed | Upload or URL | Stays on our machine | Stays on our machine | Stays on our machine |
| Output | GLB (v2 default), PBR textures optional, polycount limit settable | GLB | GLB | GLB | Mesh without PBR; lower quality |
| Spending safety | **Per-key monthly credit limit** set at the provider, plus our own cap | Prepaid balance | Our own hardware budget | Same | Same |
| Speed | A few minutes, polled | About a minute | Tens of seconds on a large GPU | About a minute | Seconds |
| Operational load | None | None | A GPU server to run and patch | Same, plus licence limits | Small GPU server |

### Notes

- **Self-hosting is not free here.** RoomFit has no GPU server. Renting a
  24 GB GPU costs more per month than hundreds of hosted generations at
  RoomFit's expected volume, and adds a service to run and secure.
- **Hunyuan3D 2.1** is ruled out for a product that may serve EU or UK users.
- **TripoSR** is cheap to run but its untextured, lower-detail output would
  look worse than RoomFit's own parametric models.
- **Meshy API v1** stops working on 15 March 2027, so the adapter targets
  **v2** (`POST /openapi/v2/image-to-3d`, `GET /openapi/v2/tasks/{id}`).

## Recommendation

**Meshy API v2, model `meshy-7.1` with `texture_model: "meshy-7"`, 2K
textures, GLB only, `target_polycount` 30,000.** It costs 30 credits per
textured model. At the Pro plan rate that's about $0.60 each, so **$5 a month
would cover about 8 models**.

- **Why Meshy over Tripo**, which is about half the price:
  - Meshy lets you set a monthly credit limit on the key itself. That gives a
    second cap outside RoomFit that holds even if RoomFit has a bug.
  - Failed tasks are refunded.
  - The photo goes in the request body, so it never needs a public link.
  - Its v2 reference is complete enough to write the adapter without guessing.
- **If price matters more than these safeguards**, Tripo is the alternative. It
  would need its own adapter behind the same interface.

### What the owner would approve

1. A Meshy account on a paid plan, with API credits bought in its subscription
   settings.
2. An API key with a **monthly credit limit** set on Meshy's API keys page (for
   example 300 credits, about 10 models).
3. These RoomFit settings:
   - `ROOMFIT_ASSET_PROVIDER=meshy`
   - `ROOMFIT_ASSET_API_KEY=…`
   - `ROOMFIT_ASSET_MONTHLY_CAP_CENTS` (RoomFit's own cap, counted at
     `ROOMFIT_ASSET_COST_CENTS` per model, 60 by default)
   - `ROOMFIT_ASSET_USER_MONTHLY` (models per user per month, 5 by default)

Until all of these are set, generation stays off. The app says so, and it
offers the two free routes below.

## What is built now (no spending)

- **Provider interface** (`apps/api/roomfit/assets/providers.py`):
  - `disabled` (default)
  - `fixture`: returns a small test GLB; test environment only, and labelled as a fixture
  - `meshy`: the v2 adapter, tested against recorded responses only
- **GLB upload**: a model you already have, for example from a manufacturer's
  site. RoomFit checks it is a real GLB 2.0 file with nothing loaded from
  outside it, no compression the viewer can't read, at most 20 MB and at most
  300,000 triangles.
- **Parametric builder**: a cabinet, chest of drawers, sideboard or bookcase
  built from your choices of drawers, doors, shelves, legs or plinth and
  handles, with colours that can come from your photo. It is labelled
  **Built from your choices**, never "generated".
- **In the browser**:
  1. Preview the model.
  2. Turn its front to face the right way.
  3. Confirm the real width, depth and height, with a note when the model's
     proportions differ from your measurements.
  4. Approve it into your furniture library, then add it to any room.

## Limits

- Collisions use the confirmed box, so a model with an irregular shape (a
  round table) still blocks its full rectangle, as every RoomFit piece does.
- A model is stretched to the confirmed size. A model with very different
  proportions will look stretched; the editor warns when width, depth or height
  differs by more than 15%.
- Only the owner's account can load a piece's model. People a room is shared
  with see the piece's catalog model instead.
- Draco- or meshopt-compressed GLBs are refused with a clear message, because
  reading them would need extra decoder files.
