"""The landing page's sample room: every status and message it shows is the engine's."""

import json
from pathlib import Path

import pytest

from roomfit.geometry import SceneDocument, validate_scene

SAMPLES = (
    Path(__file__).resolve().parents[4]
    / "apps"
    / "web"
    / "src"
    / "features"
    / "landing"
    / "samples.json"
)
STATES = json.loads(SAMPLES.read_text(encoding="utf-8"))["states"]


@pytest.mark.parametrize("state", STATES, ids=lambda s: s["id"])
def test_what_the_landing_page_says_is_what_the_engine_says(state: dict) -> None:
    report = validate_scene(SceneDocument.model_validate(state["scene"]))

    assert state["status"] == report.status.value
    assert state["errors"] == sum(i.severity.value == "error" for i in report.issues)
    assert state["messages"] == [i.message for i in report.issues]
    assert state["conflict_ids"] == sorted(
        {item for i in report.issues if i.severity.value == "error" for item in i.item_ids}
    )


def test_the_story_is_a_problem_then_three_fixes() -> None:
    before, *options = STATES
    assert before["status"] == "invalid" and before["errors"] > 0
    assert len(options) == 3 and all(o["errors"] == 0 and not o["messages"] for o in options)
    # Three different arrangements, not one shown three times.
    placements = [
        tuple((i["x_mm"], i["y_mm"], i["rotation_deg"]) for i in o["scene"]["items"]) for o in options
    ]
    assert len(set(placements)) == 3
    # The options only move furniture that was there.
    ids = {i["id"] for i in before["scene"]["items"]}
    assert all({i["id"] for i in o["scene"]["items"]} == ids for o in options)
