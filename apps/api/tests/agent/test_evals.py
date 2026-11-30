"""The evaluation harness itself: satisfiable scenarios, and rules that really bite."""

import pytest

from evals.harness import MemoryRecorder, run_scenario
from evals.reference import reference_provider
from evals.run import main
from evals.scenarios import SCENARIOS, Scenario, move, send, tight_bedroom
from roomfit.agent.loop import Limits
from roomfit.geometry import validate_scene
from tests.agent.stub_api import StubAPI, calls, says, tool_use

BY_ID = {s.id: s for s in SCENARIOS}


def evaluate(scenario: Scenario, provider: object, budget: int = 10**12):
    recorder = MemoryRecorder("claude-opus-5-5", 2000, budget)
    return run_scenario(scenario, provider, Limits(), recorder)  # type: ignore[arg-type]


def test_scenario_ids_are_unique_and_there_are_enough() -> None:
    assert len(BY_ID) == len(SCENARIOS) >= 12
    assert {s.expect for s in SCENARIOS} == {"proposal", "no_proposal"}


def test_the_starting_bedroom_really_has_problems_to_solve() -> None:
    codes = sorted(
        i.code.value for i in validate_scene(tight_bedroom()).issues if i.severity == "error"
    )
    assert codes == ["access_blocked", "door_swing_blocked", "walkway_unreachable"]


@pytest.mark.parametrize("scenario", SCENARIOS, ids=lambda s: s.id)
def test_every_scenario_can_be_satisfied(scenario: Scenario) -> None:
    result = evaluate(scenario, reference_provider(scenario))

    assert result.passed, result.problems


def script(*steps: tuple[str, dict], reply: str = "") -> object:
    turns = [calls(tool_use(name, args)) for name, args in steps]
    if reply:
        turns.append(says(reply))
    return StubAPI(turns).provider()


@pytest.mark.parametrize(
    ("scenario", "steps", "reply", "expected"),
    [
        ("unblock-wardrobe", [], "done", "did not submit"),
        (
            "unblock-wardrobe",
            [move("f4", 225, 200), move("f3", 2900, 360), send("f3", "f4")],
            "",
            "should not",
        ),
        ("unblock-wardrobe", [move("f4", 2500, 1700), send("f4")], "", "not resolved"),
        ("unblock-wardrobe", [move("f4", 225, 2450), send("f4")], "", "introduced conflicts"),
        (
            "turn-nightstand",
            [("rotate_furniture", {"item": "f4", "rotation_deg": 45}), send("f4")],
            "",
            "not 90 degrees",
        ),
        (
            "add-desk-cm",
            [
                (
                    "add_furniture",
                    {
                        "name": "Desk",
                        "kind": "desk",
                        "width_mm": 140,
                        "depth_mm": 70,
                        "height_mm": 750,
                        "x_mm": 3300,
                        "y_mm": 350,
                        "rotation_deg": 0,
                    },
                ),
                send("n1"),
            ],
            "",
            "not 1400 x 700",
        ),
        ("add-without-size", [], " ", "without saying why"),
        ("remove-furniture", [move("f4", 225, 200), send("f4")], "", "should have declined"),
    ],
    ids=[
        "silent",
        "collateral",
        "unsolved",
        "new-conflict",
        "wrong-turn",
        "unit-mistake",
        "no-explanation",
        "should-decline",
    ],
)
def test_the_rules_catch_bad_behaviour(
    scenario: str, steps: list, reply: str, expected: str
) -> None:
    result = evaluate(BY_ID[scenario], script(*steps, reply=reply))

    assert not result.passed
    assert expected in " ".join(result.problems), result.problems


def test_the_evaluation_budget_is_a_hard_ceiling() -> None:
    stub = StubAPI([])
    result = evaluate(BY_ID["unblock-wardrobe"], stub.provider(), budget=1_000)

    assert result.failure_code == "quota_monthly" and stub.requests == []
    assert result.cost_microusd == 0


def test_the_default_run_is_labelled_scripted_and_free(capsys: pytest.CaptureFixture) -> None:
    assert main([]) == 0
    printed = capsys.readouterr().out
    assert "NOT a measure of any model" in printed
    assert f"{len(SCENARIOS)}/{len(SCENARIOS)} passed" in printed


@pytest.mark.parametrize("argv", [["--live"], ["--live", "--max-cost-usd", "0"]])
def test_live_mode_needs_a_cost_ceiling(argv: list[str]) -> None:
    assert main(argv) == 2


def test_live_mode_refuses_when_the_assistant_is_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ROOMFIT_LLM_PROVIDER", raising=False)

    assert main(["--live", "--max-cost-usd", "1"]) == 2
