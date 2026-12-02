# RoomFit AI

Know what fits. Make your space work.

Plan real furniture in a measured room, in 2D and 3D, with a deterministic
geometry engine deciding what fits.

> **Status: local development only.** Milestones A, B, E0 and product
> Milestones 1 (design system, tabbed studio, history and restore, room
> resizing, room management), 2 (deterministic layout options, no AI), 3
> (furniture catalog, better 3D) and 5 (landing page, read-only links, printable
> plan) are done, part 1 of 6 (rooms from photos with private, metadata-free
> photo storage; nothing is measured from photos), 7 (your own furniture,
> coloured from a photo), plus the local parts of 8 (rate limits, Content-Security-Policy,
> a restore drill). The assistant (Milestones C and 4) has been checked against a
> real model, OpenAI's GPT-6 Luna (13 of 13 evaluation scenarios in two runs),
> and is **off by default**. The fit
> engine uses simplified models: see [what it
> assumes](docs/02-architecture.md#modelling-decisions) and the [milestone
> status](docs/04-milestone-status.md).

## Run it locally

You need Python 3.12+, Node 24+ and Docker (for PostgreSQL, photo storage and
the test sign-in provider). Commands are
PowerShell, run from the repository root.

First-time setup:

```powershell
docker compose up -d --wait
```

```powershell
python -m venv apps/api/.venv
```

```powershell
apps/api/.venv/Scripts/python -m pip install -c apps/api/constraints.txt -e "apps/api[dev]"
```

```powershell
apps/api/.venv/Scripts/python -m alembic -c apps/api/alembic.ini upgrade head
```

```powershell
npm --prefix apps/web ci
```

Then run each of these in its own terminal:

```powershell
apps/api/.venv/Scripts/python -m uvicorn roomfit.main:create_app --factory --app-dir apps/api --port 8100 --reload
```

```powershell
npm --prefix apps/web run dev
```

Photos are cleaned of metadata by a background worker. Run it in a third
terminal, or start the API with `$env:ROOMFIT_JOBS_IN_PROCESS = "true"` to run
jobs inside it:

```powershell
apps/api/.venv/Scripts/python -m roomfit.jobs.worker
```

Open <http://localhost:3100> (use `localhost`, not `127.0.0.1`, or sign-in will
not match its cookie). API docs are at <http://127.0.0.1:8100/docs>.

After pulling changes, apply database migrations again with the `alembic` command
above, and run `docker compose up -d --wait`.

### Signing in

Sign-in goes through [Dex](https://dexidp.io), a real OpenID Connect provider
that runs locally. Its two throwaway test accounts and their password are listed
at the top of [infra/dex/config.yaml](infra/dex/config.yaml).

Rooms saved before sign-in existed belong to no account. To move them to a test
account, sign in with it once, then run:

```powershell
apps/api/.venv/Scripts/python scripts/claim_dev_rooms.py --email ana@example.test
```

### Furniture catalog

**Furniture → Catalog** lists 20 generic furniture families with size variants
and finishes: search, filter by room, style or size, and mark favourites (saved
with your account). Sizes are typical, not specific products, so pieces start
unconfirmed until you measure yours. Your own measured furniture is under **My
measurements**. To measure 3D frame times and download sizes on your machine
(production build, about a minute), in `apps/web`:

```powershell
$env:RF_PERF = "1"; $env:PW_CHANNEL = "msedge"; npx playwright test e2e/perf-3d.spec.ts
```

### Rooms from photos

"No measurements yet? Start from photos" creates a room from rough sizes,
marked as estimated: it can't pass all checks until you confirm you've measured
the walls and ceiling. Photos sit in the Room tab as private references. They
are stored in S3-compatible storage (locally SeaweedFS on port 8333, since
MinIO's images are no longer published), cleaned of location and camera
details, and deleted with their room or account. Nothing is measured from them.

### Your own furniture

**My furniture** in the studio keeps pieces you own: pick the catalog model
it looks most like and its material, type its sizes, and add a photo. The
photo's main colours are offered for the piece's colour, and a second one for
its legs and frame. Saved pieces can be edited and added to any room. Shapes stay parametric; nothing is read from the photo
except colours.

### Working with others

**Share** (owner only) also makes single-use invitation links: a viewer can
look and comment, an editor can change the room. Rooms you were invited into
appear in your list; you can leave them. Comments are on the History tab, and
on the viewer's page.

### Planning aids

- **Clearance map** on the plan: free width between furniture and walls.
- **Shopping** tab: what is still to buy, prices, currency and budget, and
  what to check before buying. Printed with the plan.
- **Push against a wall** on the Item tab, and **Ctrl+K** for any command.
- **Try a sample room**, room **templates**, **archive**, and **homes** to group
  rooms, on the rooms page.
- **Account**: default unit, reduce motion, and a JSON download of your data.
- **Admin view** at `/admin` for account ids listed in `ROOMFIT_ADMIN_USER_IDS`
  (your id is on the Account page).

### Sharing and printing

**Share** in the studio header makes a read-only link to the saved version
(1, 7 or 30 days), lists working links and turns them off. The same panel
opens a printable plan with a furniture list. If you change the landing
page's sample room or the engine, regenerate its results:

```powershell
apps/api/.venv/Scripts/python scripts/landing_samples.py
```

### Layout options

In a room with furniture, open **Suggestions → Show layout options**. RoomFit
works out up to three arrangements itself (no AI, no cost), checks each with the
fit engine, and shows them side by side. Preview one, then review and apply it
like any suggestion. To measure the generator against its benchmark rooms:

```powershell
apps/api/.venv/Scripts/python scripts/layout_benchmark.py
```

### Trying suggested changes

The assistant is off by default. To try the review, apply, reject and undo screens with a
suggestion **written by hand**, sign in once, then run:

```powershell
apps/api/.venv/Scripts/python scripts/example_suggestion.py --email ana@example.test
```

It creates a new room and prints its address.

### The assistant (off by default)

**Turning it on spends money and sends room data to the model provider.**
It needs `ROOMFIT_LLM_PROVIDER` (`anthropic` or `openai`), `ROOMFIT_LLM_API_KEY`,
`ROOMFIT_LLM_MONTHLY_COST_CAP_USD` above zero, and a `ROOMFIT_LLM_MODEL` with a
known price that belongs to that provider (`gpt-6-luna` for OpenAI). Set them as
environment variables for the API process and never commit the key. Only
`ROOMFIT_LLM_*` is read: the machine's own `ANTHROPIC_*` and `OPENAI_*`
credentials and base URLs are ignored, and the Anthropic assistant stays off if
`ANTHROPIC_CUSTOM_HEADERS` is set. Other limits are in
[.env.example](.env.example).

The app's cap is an estimate based on a price table dated in
`roomfit/agent/pricing.py`. Also set a spending limit in the provider's console.

**Evaluating it.** In `apps/api`, this replays hand-written solutions. It is free
and tests the harness only, **not any model**:

```powershell
.venv/Scripts/python -m evals.run
```

This calls a **real, paid** model (the one set in `ROOMFIT_LLM_*`) and stops at
the amount given:

```powershell
.venv/Scripts/python -m evals.run --live --max-cost-usd 3.00
```

### Using a hosted provider

Create a confidential web application at any OpenID Connect provider that
supports the authorization code flow with PKCE. Register
`<your web address>/api/auth/callback` as its redirect address, then set
`ROOMFIT_PUBLIC_URL`, `ROOMFIT_OIDC_ISSUER`, `ROOMFIT_OIDC_CLIENT_ID` and
`ROOMFIT_OIDC_CLIENT_SECRET` (see [.env.example](.env.example)). Only Dex has been
tested.

### Before serving anyone else

- A free setup (Render, Neon, Cloudflare R2, Auth0) is prepared in
  `render.yaml`, with step-by-step instructions in
  [docs/07-deployment.md](docs/07-deployment.md). Nothing is deployed.
- Set the same `ROOMFIT_PROXY_SECRET` (32+ characters) on the web server and
  the API, and `ROOMFIT_PROXY_HOPS` to the number of proxies in front of the
  web server. The API's rate limits key on the address the web server reports.
- The limits are per API process; add limits at the hosting edge too.
- Check that backups restore. Locally:

```powershell
apps/api/.venv/Scripts/python scripts/restore_drill.py
```

On macOS or Linux, use `apps/api/.venv/bin/python`.

## Test

PostgreSQL, the photo storage and Dex must be running (`docker compose up -d --wait`). The API tests create and wipe `roomfit_test`; the
end-to-end tests create and wipe `roomfit_e2e`. Your development data is not touched.

In `apps/api`, with the virtual environment active:

```powershell
pytest; ruff check .; ruff format --check .; mypy
```

In `apps/web`:

```powershell
npm test; npm run lint; npm run typecheck
```

End to end, using Playwright's browser (install it once with
`npx playwright install chromium`):

```powershell
npm run e2e
```

To use an installed Edge instead of downloading a browser:

```powershell
$env:PW_CHANNEL = "msedge"; npm run e2e
```

## After changing the API

```powershell
apps/api/.venv/Scripts/python scripts/export_openapi.py
```

```powershell
npm --prefix apps/web run gen:api
```

CI fails if either generated file is stale.

## Documents

1. [PRD review](docs/01-prd-review.md): gaps, risks and proposed decisions
2. [Architecture](docs/02-architecture.md): structure, database, AI agent and geometry design
3. [Plan and risks](docs/03-plan-and-risks.md): phases, risk assessment, first milestone
4. [Milestone status](docs/04-milestone-status.md): implemented, verified, incomplete, blocked
5. [Milestones C and D plan](docs/05-milestones-c-d-plan.md): evidence, decisions, risks, increments
