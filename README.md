# RoomFit AI

Know what fits. Make your space work.

Plan real furniture in a measured room, in 2D and 3D, with a deterministic
geometry engine deciding what fits.

> **Status: Milestones A and B, local development only.** There is **no
> authentication** yet, so the API refuses to start in production mode. There are
> **no AI features** yet. The fit engine checks collisions, door movement, access
> space, walking routes and tight fits using simplified models. See
> [what it assumes](docs/02-architecture.md#modelling-decisions) and the
> [milestone status](docs/04-milestone-status.md).

## Run it locally

You need Python 3.12+, Node 24+ and Docker (for PostgreSQL). Commands are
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

Open <http://localhost:3100>. API docs are at <http://127.0.0.1:8100/docs>.

On macOS or Linux, use `apps/api/.venv/bin/python`.

## Test

PostgreSQL must be running. The API tests create and wipe `roomfit_test`; the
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
