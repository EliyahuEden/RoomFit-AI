# Milestones C and D: implementation plan

Written 2026-11-30. Live status is in [04-milestone-status.md](04-milestone-status.md).

**Progress:** C-1 to C-5 are built and tested against a stub. C-6 is not started.
Milestone D, H-1 and R-1 are not started.

## 1. Evidence

### Repository (checked today)
- Tests pass on the working tree: 355 backend, 135 web, 28 end to end; `mypy` and
  `ruff` clean. CI passed on GitHub for `731390f` and `7e46855`.
- The approval workflow (proposals, apply, reject, undo) is built but **not
  committed**, so it has not run in CI.
- No code calls a model.
- Engine time with every check, local median: 1.2 ms at 6 items, 3.6 ms at 15,
  20–28 ms at 50. This sets the layout search budget.
- Scene revisions are already stored append-only; no API lists or restores them.
- Room outline and ceiling cannot be edited after creation. Openings are tied to
  a wall **index** and offset, which is the hard part of editing a room.

### Model API (official docs, read today; none shows a "last updated" date)

| Model | ID | Input / output, USD per million tokens |
| --- | --- | --- |
| Opus 5.5 | `claude-opus-5-5` | 4 / 20 |
| Sonnet 5.5 | `claude-sonnet-5-5` | 2 / 10 |
| Haiku 5.5 (prompts to 100k) | `claude-haiku-5-5` | 0.10 / 0.50 |
| Fable 5.2 | `claude-fable-5-2` | 8 / 40 |

- Forced tool choice (`any`, `tool`) is rejected on Opus 5.5, Sonnet 5.5 and
  Fable 5.2. Use `auto` with `strict: true`.
- Strict schemas support no numeric or string-length limits and no `oneOf`;
  objects need `additionalProperties: false`. **The server must validate every
  argument itself.** (The limits come from a summarised part of the page.)
- Thinking blocks must be returned unchanged inside a tool loop.
- `temperature`: not documented on the pages read, so it is not sent.
- Stop reasons include `refusal` and `max_tokens`.

### Python SDK 2.14.0 (read from the installed source)
- With no key argument it looks for credentials in environment variables and
  saved profiles on disk, and reads `ANTHROPIC_BASE_URL`. **On this machine that
  variable is set.**
- `ANTHROPIC_CUSTOM_HEADERS` is merged into requests even with an explicit key.
- Defaults: 2 automatic retries and a 10 minute timeout.

Not verified: no real model call has been made. SDK behaviour is exercised only
against a local stub.

## 2. Architecture decisions

| # | Decision | Reason |
| --- | --- | --- |
| C1 | **Off by default, three keys to turn.** Needs `ROOMFIT_LLM_PROVIDER`, `ROOMFIT_LLM_API_KEY` and a monthly cost cap above zero | No accidental spending |
| C2 | Only `ROOMFIT_LLM_*` configures it; key and base URL are passed explicitly; refuse to enable if `ANTHROPIC_CUSTOM_HEADERS` is set | Never borrow the machine's own credentials |
| C3 | A narrow provider interface with one real implementation. **No fake provider in product code.** Tests point the real implementation at a local stub of the HTTP API, allowed only in the test environment | The real request and response code is what gets tested |
| C4 | A model without a known price cannot be enabled | A cost cap is meaningless without a price |
| C5 | **Money is reserved before each call** at its worst case, under a database lock, then settled from reported usage. If usage is unknown (timeout), the reservation stands. Integer micro-dollars | Parallel requests cannot overshoot the cap |
| C6 | Cost records outlive account deletion with the user link removed | Deleting an account must not reset the global cap |
| C7 | Tools: read scene, move, rotate, add, validate, start over, submit. **No remove, no resize, no apply** | A model could otherwise "solve" a room by deleting or shrinking real furniture |
| C8 | New **locked** flag per item (scene schema 3). Suggestions cannot change locked items | "Don't move the bed" must be enforced, not requested |
| C9 | The model sees short aliases and geometry. No project name, email or user id | Less personal data; fewer mistyped ids |
| C10 | A run creates a proposal only through `submit_proposal`, via the same service the API uses | One approval path |
| C11 | Runs execute on a background thread with status polling and cancel. One active run per user. No Redis yet | A web request is the wrong place for a long loop |
| C12 | The interface offers the assistant only when the server says it is enabled, labelled experimental. Model-written reasons are marked unverified, beside engine-computed facts | No pretend features; no trusting prose |

### Layout generator (Milestone D)
| # | Decision | Reason |
| --- | --- | --- |
| D1 | Deterministic search, no model needed for placement | Reproducible and testable; works with AI off |
| D2 | Candidate positions anchored to walls and obstacles at the item's access-friendly rotations, then a coarser free grid for tables and chairs | Real rooms mostly put large furniture on walls |
| D3 | Backtracking, most-constrained item first. Cheap rectangle checks prune; the **real engine** accepts or rejects every full layout | The engine stays the only authority |
| D4 | Fixed node budget plus wall-clock limit, seeded; results replay exactly | Honest budgets and stable tests |
| D5 | Outcomes: `found`; `proven_infeasible` only from necessary conditions (an item fits no wall or rotation, exceeds the ceiling, or required solid areas exceed floor area); `none_found` otherwise, including an exhausted grid | A finite grid cannot prove that nothing fits |
| D6 | "Valid" means no engine errors, shown with its real status (`valid` or `partially_verified`) | Never upgrade a status |
| D7 | Distinct: a major item differs by wall or rotation, or moves over 500 mm | Prevents near-duplicates |
| D8 | Ranking by separate measured scores (narrowest walkway, largest free rectangle, access depth beyond the minimum, desk distance to a window), shown individually with user-chosen weights | No unexplained single score |
| D9 | CP-SAT only if the benchmark shows the backtracking search is not enough | Avoids a heavy dependency without evidence |

## 3. Risks

| Risk | L | I | Mitigation |
| --- | --- | --- | --- |
| Model misunderstands the request | M | M | Diff preview, engine verdict, approval, evaluation set |
| Model "solves" by cheating | M | H | C7, C8, furniture-only operations |
| Prompt injection through item names or the request | M | M | Structural limits: no apply tool, project fixed by the server, closed operations. Tested with an adversarial script. Prompt wording is not relied on |
| Runaway cost | L | H | C1, C4, C5, per-run call and token limits, daily user quota, monthly global cap, no auto-retry |
| Recreating an account resets the daily quota | M | M | Global cap still holds. Before public use, key quotas to a hashed identity and say so in the privacy policy |
| Room data sent to a third party | H | M | Notice beside the box; minimal payload (C9); provider terms in the privacy policy |
| A process restart strands a run | M | L | Runs older than their deadline are shown as failed; their cost reservations stand |
| Strict-schema or API behaviour differs from the docs | M | M | **Unverified until a real run.** Short supervised smoke test first |
| Search too slow or finds nothing in crowded rooms | M | M | Benchmark gate; budgets; honest `none_found` |
| Wall indices break when a room is edited | H | M | See R below |

## 4. Increments and acceptance criteria

Estimates are effort in focused working days for one developer. They are
planning guesses, not measurements or promises.

### Milestone C
| Inc. | Delivers | Accepted when | Est. |
| --- | --- | --- | --- |
| C-1 | Schema 3 with locked items; tool layer over a candidate scene | v1 and v2 rooms upgrade; locked items cannot be changed by any suggestion; tool arguments strictly validated | 1–2 |
| C-2 | Settings, provider interface, Anthropic provider, prices, cost ledger, quotas | Disabled by default; ambient credentials never used; parallel reservations cannot pass a cap | 1–2 |
| C-3 | Agent loop, run records, tool logs, run API with cancel | Every failure type ends in a recorded, safe state with no room change; logs hold no request text or scene | 2–3 |
| C-4 | Evaluation harness and scenarios | Each scenario has an engine-checked reference solution; invariants are checked in code; live mode needs an explicit cost flag | 1–2 |
| C-5 | Request box, progress, cancel, per-change reasons, unmet constraints | Hidden when disabled; full flow passes against the stub | 1–2 |
| **C-6** | **Real-model verification** | A real run completes end to end and the evaluation set has real pass rates and costs. **Needs your approval, a key and caps** | 1 |

**Milestone C is not complete, and the product has no verified AI feature, until
C-6 passes.**

### Milestone D (needs no model)
| Inc. | Delivers | Accepted when | Est. |
| --- | --- | --- | --- |
| D-1 | Benchmark rooms (at least 20: feasible, infeasible, crowded) and feasibility proofs | Every "proven" case is truly impossible; none is a feasible room | 1–2 |
| D-2 | Candidate generation and budgeted search | Every returned layout passes the engine; same seed, same result | 3–4 |
| D-3 | Diversity and measurable ranking | Options meet D7; each score has tests | 2 |
| D-4 | Side-by-side comparison and apply on approval | Reuses proposals; outcomes worded per D5 | 2–3 |

Benchmark gates before D-4: on feasible fixtures, at least one solution in 90%
and two distinct ones in 80%, within 10 s each on this machine; zero invalid
layouts returned. These targets will be revised if measurement shows they are
wrong, and the change recorded.

### Product improvements
| Inc. | Delivers | Accepted when | Est. |
| --- | --- | --- | --- |
| H-1 | Revision history: list, preview, restore as a **new** revision | Nothing is overwritten; restore uses the revision guard | 1–2 |
| R-1 | Edit room measurements | See below | 2–3 |

**R, editing a room:** change width, depth, cut-out and ceiling, keeping the
shape and corner so wall indices stay stable. Openings keep their wall and their
distance from its left or top end. Furniture never moves by itself. Show a
preview listing openings that no longer fit (the user must fix or remove them
before saving) and furniture now outside the room (saved, and reported by the
engine). Editing clears "everything is entered". Changing shape type is out of
scope.

**Order:** C-1 to C-5 now. Then H-1 and R-1 (free, and useful without AI), D-1 to
D-4, and C-6 whenever you approve spending. D does not depend on C-6.

## 5. What needs your approval

| Item | When |
| --- | --- |
| Any real model call: provider account, key, monthly cap, per-user daily limits | C-6 |
| Which model to evaluate first (default configured: `claude-opus-5-5`; Sonnet 5.5 costs half as much) | C-6 |
| Deployment or any hosted service | Not planned here |

**Rough cost of one run, an estimate only:** with 4–8 model calls, about
15,000–40,000 input and 2,000–6,000 output tokens: roughly $0.10–0.28 on Opus 5.5
or $0.05–0.14 on Sonnet 5.5. Thinking tokens are billed as output and could push
this higher. C-6 replaces the estimate with measurements.
