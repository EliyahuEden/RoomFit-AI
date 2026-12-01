"""Measure the layout generator on the benchmark rooms against the plan 05 gates.

Run from the repository root:

    apps/api/.venv/Scripts/python scripts/layout_benchmark.py [--seeds 3]

Timings are from this machine and vary with its load. Every returned option is
re-checked with the engine; any error fails the run.
"""

import argparse
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "apps" / "api"))

from roomfit.geometry import validate_scene
from roomfit.geometry.report import Severity
from roomfit.layout import LayoutOutcome, generate_layouts
from tests.layout.rooms import ROOMS

GATE_ONE, GATE_TWO, GATE_SECONDS = 0.9, 0.8, 10.0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", type=int, default=3)
    args = parser.parse_args()

    solvable = [r for r in ROOMS if r.kind in ("feasible", "crowded")]
    one = two = invalid = wrong_proof = 0
    slowest = 0.0
    times: list[float] = []
    print(
        f"{'room':26} {'kind':10} {'seed':>4} {'outcome':18} {'opts':>4} {'nodes':>6} {'sec':>5}"
    )
    for room in ROOMS:
        for seed in range(args.seeds):
            start = time.perf_counter()
            result = generate_layouts(room.scene, seed=seed)
            seconds = time.perf_counter() - start
            times.append(seconds)
            slowest = max(slowest, seconds)
            for option in result.options:
                if any(
                    i.severity is Severity.ERROR
                    for i in validate_scene(option.scene).issues
                ):
                    invalid += 1
            if room in solvable:
                one += len(result.options) >= 1
                two += len(result.options) >= 2
                wrong_proof += result.outcome is LayoutOutcome.PROVEN_INFEASIBLE
            print(
                f"{room.name:26} {room.kind:10} {seed:>4} {result.outcome:18} "
                f"{len(result.options):>4} {result.nodes:>6} {seconds:>5.2f}"
            )

    runs = len(solvable) * args.seeds
    print()
    print(f"solvable runs: {runs}")
    print(f"at least one option: {one / runs:.0%} (gate {GATE_ONE:.0%})")
    print(f"at least two distinct: {two / runs:.0%} (gate {GATE_TWO:.0%})")
    print(
        f"slowest: {slowest:.2f} s, median {statistics.median(times):.2f} s (gate {GATE_SECONDS} s)"
    )
    print(f"invalid options returned: {invalid}")
    print(f"solvable rooms called impossible: {wrong_proof}")
    passed = (
        one / runs >= GATE_ONE
        and two / runs >= GATE_TWO
        and slowest <= GATE_SECONDS
        and invalid == 0
        and wrong_proof == 0
    )
    print("GATES PASSED" if passed else "GATES FAILED")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
