# RoomFit AI

Know what fits. Make your space work.

Plan real furniture in a measured room, in 2D and 3D, with a deterministic
geometry engine deciding what fits.

> **Status: local development only.** Milestones A, B, E0 and product
> Milestones 1 (design system, tabbed studio, history and restore, room
> resizing, room management) and 2 (deterministic layout options, no AI) are
> done. Milestone
> C is built but **its AI path has never run against a real model**, and the
> assistant is **off by default**. The fit
> engine uses simplified models: see [what it
> assumes](docs/02-architecture.md#modelling-decisions) and the [milestone
> status](docs/04-milestone-status.md).

## Run it locally

You need Python 3.12+, Node 24+ and Docker (for PostgreSQL and the test sign-in
provider). Commands are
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

**Turning it on spends money and sends room data to the model provider.** It
needs all three of `ROOMFIT_LLM_PROVIDER=anthropic`, `ROOMFIT_LLM_API_KEY` and
`ROOMFIT_LLM_MONTHLY_COST_CAP_USD` above zero. Set them as environment variables
for the API process and never commit the key. Only `ROOMFIT_LLM_*` is read: the
machine's own `ANTHROPIC_*` credentials and base URL are ignored, and the
assistant stays off if `ANTHROPIC_CUSTOM_HEADERS` is set. Other limits are in
[.env.example](.env.example).

The app's cap is an estimate based on a price table dated in
`roomfit/agent/pricing.py`. Also set a spending limit in the provider's console.

**Evaluating it.** In `apps/api`, this replays hand-written solutions. It is free
and tests the harness only, **not any model**:

```powershell
.venv/Scripts/python -m evals.run
```

This calls a **real, paid** model and stops at the amount given:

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

On macOS or Linux, use `apps/api/.venv/bin/python`.

## Test

PostgreSQL and Dex must be running (`docker compose up -d --wait`). The API tests create and wipe `roomfit_test`; the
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
