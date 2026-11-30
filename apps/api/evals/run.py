"""Evaluate the assistant.

    python -m evals.run                      # replay references: tests the harness, free
    python -m evals.run --live --max-cost-usd 3.00   # a REAL model: spends money

Live mode needs ROOMFIT_LLM_PROVIDER, ROOMFIT_LLM_API_KEY and a monthly cap, and
never spends more than --max-cost-usd. Do not run it without approval to spend.
"""

import argparse
import json
import sys
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

from evals.harness import MemoryRecorder, ScenarioResult, run_scenario
from evals.reference import reference_provider
from evals.scenarios import SCENARIOS, Scenario
from roomfit.agent.factory import build_provider, why_disabled
from roomfit.agent.loop import PROMPT_VERSION
from roomfit.agent.pricing import PRICES_CHECKED_ON
from roomfit.agent.provider import ModelProvider
from roomfit.agent.tools import TOOLS_VERSION
from roomfit.config import Settings
from roomfit.db.agent_runs import limits_from, microusd
from roomfit.geometry import ENGINE_VERSION

RESULTS = Path(__file__).parent / "results"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="call a real model (costs money)")
    parser.add_argument("--max-cost-usd", type=Decimal, help="required with --live")
    parser.add_argument("--only", help="run scenarios whose id contains this text")
    parser.add_argument("--repeat", type=int, default=1, help="runs per scenario")
    args = parser.parse_args(argv)

    settings = Settings()
    chosen = [s for s in SCENARIOS if not args.only or args.only in s.id]
    real: ModelProvider | None = None
    if args.live:
        if args.max_cost_usd is None or args.max_cost_usd <= 0:
            print("--live needs --max-cost-usd above zero.")
            return 2
        real = build_provider(settings)
        if real is None:
            print(f"The assistant is not enabled: {why_disabled(settings)}")
            return 2
        print(f"LIVE: model {real.model}. Spending at most ${args.max_cost_usd}.")
    else:
        print("SCRIPTED REFERENCE RUN. This checks the harness and that each scenario can be")
        print("satisfied. It is NOT a measure of any model.")

    budget = microusd(args.max_cost_usd) if args.live else 10**12
    results: list[ScenarioResult] = []
    spent = 0
    for scenario in chosen:
        for _ in range(args.repeat):
            provider = real or _reference(scenario)
            recorder = MemoryRecorder(provider.model, provider.max_output_tokens, budget - spent)
            result = run_scenario(scenario, provider, limits_from(settings), recorder)
            spent += recorder.spent_microusd
            results.append(result)
            mark = "PASS" if result.passed else "FAIL"
            cost = f"  ${result.cost_microusd / 1e6:.4f}  {result.seconds}s" if args.live else ""
            print(f"{mark}  {result.id:22} calls={result.model_calls}{cost}")
            for problem in result.problems:
                print(f"        {problem}")

    passed = sum(r.passed for r in results)
    print(f"{passed}/{len(results)} passed")
    if args.live:
        _write(real, settings, results, spent)
    return 0 if passed == len(results) else 1


def _reference(scenario: Scenario) -> ModelProvider:
    return reference_provider(scenario)


def _write(
    provider: ModelProvider | None,
    settings: Settings,
    results: list[ScenarioResult],
    spent: int,
) -> None:
    assert provider is not None
    latencies = sorted(r.seconds for r in results)
    report = {
        "when": datetime.now(UTC).isoformat(),
        "model": provider.model,
        "effort": settings.llm_effort,
        "versions": {
            "prompt": PROMPT_VERSION,
            "tools": TOOLS_VERSION,
            "engine": ENGINE_VERSION,
        },
        "prices_checked_on": PRICES_CHECKED_ON,
        "passed": sum(r.passed for r in results),
        "total": len(results),
        "cost_microusd": spent,
        "median_seconds": latencies[len(latencies) // 2] if latencies else None,
        "max_seconds": latencies[-1] if latencies else None,
        "results": [r.as_dict() for r in results],
    }
    RESULTS.mkdir(exist_ok=True)
    path = RESULTS / f"{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{provider.model}.json"
    path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Spent ${spent / 1e6:.4f}. Report: {path}")


if __name__ == "__main__":
    sys.exit(main())
