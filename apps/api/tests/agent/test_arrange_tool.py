"""The assistant's layout-search tool: only engine-passing arrangements reach the draft."""

import itertools
import json

from evals.scenarios import tight_bedroom
from roomfit.agent.tools import TOOL_DEFINITIONS, CandidateSession
from roomfit.geometry import validate_scene
from roomfit.geometry.report import Severity


def session(**changes: object) -> CandidateSession:
    counter = itertools.count(1)
    return CandidateSession(tight_bedroom(**changes), new_id=lambda: f"added-{next(counter)}")


def arrange(
    run: CandidateSession, keep: list[str] | None = None, profile: str = "functional"
) -> dict:
    outcome = run.execute(
        "arrange_furniture",
        {"keep_in_place": keep or [], "profile": profile, "reason": "The door is blocked"},
    )
    return {"ok": outcome.ok, **json.loads(outcome.content)}


def errors(run: CandidateSession) -> int:
    report = validate_scene(run.candidate())
    return sum(i.severity is Severity.ERROR for i in report.issues)


def position(run: CandidateSession, item_id: str) -> tuple[float, float, int]:
    item = next(i for i in run.candidate().items if i.id == item_id)
    return item.x_mm, item.y_mm, item.rotation_deg


def test_it_is_offered_with_a_strict_schema() -> None:
    tool = next(t for t in TOOL_DEFINITIONS if t["name"] == "arrange_furniture")
    assert tool["strict"] is True
    assert tool["input_schema"]["required"] == ["keep_in_place", "profile", "reason"]


def test_it_clears_the_tight_bedroom_with_no_conflicts_left() -> None:
    run = session()
    assert errors(run) > 0

    reply = arrange(run)

    assert reply["ok"] and reply["arranged"] is True
    assert reply["conflict_count"] == 0
    assert reply["moved"], "something must have moved"
    assert errors(run) == 0


def test_a_locked_piece_does_not_move() -> None:
    run = session(lock_bed=True)
    bed = position(run, "bed")

    reply = arrange(run)

    assert reply["arranged"] is True
    assert position(run, "bed") == bed
    assert "f1" not in {m["item"] for m in reply["moved"]}


def test_a_piece_kept_in_place_does_not_move() -> None:
    run = session()
    desk = position(run, "desk")

    reply = arrange(run, keep=["f3"])

    assert reply["arranged"] is True
    assert position(run, "desk") == desk
    assert "f3" not in {m["item"] for m in reply["moved"]}


def test_a_piece_placed_by_hand_can_be_kept_while_the_rest_is_arranged() -> None:
    run = session()
    # The wardrobe against the left wall, facing into the room.
    placed = run.execute("move_furniture", {"item": "f2", "x_mm": 300, "y_mm": 2300})
    assert placed.ok
    run.execute("rotate_furniture", {"item": "f2", "rotation_deg": 270})
    wardrobe = position(run, "wardrobe")

    reply = arrange(run, keep=["f2"])

    assert reply["arranged"] is True
    assert position(run, "wardrobe") == wardrobe
    assert errors(run) == 0


def test_the_profiles_differ_and_an_unknown_profile_is_refused() -> None:
    first, second = session(), session()
    arrange(first, profile="functional")
    found = arrange(second, profile="space")

    assert found["ok"] is True
    assert first.operations != second.operations
    refused = session().execute(
        "arrange_furniture", {"keep_in_place": [], "profile": "fancy", "reason": "x"}
    )
    assert refused.ok is False
    # A rearrangement must say why.
    unexplained = session().execute(
        "arrange_furniture", {"keep_in_place": [], "profile": "space", "reason": " "}
    )
    assert unexplained.ok is False


def test_when_nothing_is_found_the_draft_is_unchanged() -> None:
    run = session()
    every = [f"f{n}" for n in range(1, 5)]

    reply = arrange(run, keep=every)

    assert reply["arranged"] is False and reply["why"]
    assert run.operations == []


def test_unknown_pieces_are_refused() -> None:
    outcome = session().execute(
        "arrange_furniture", {"keep_in_place": ["f99"], "profile": "space", "reason": "x"}
    )
    assert outcome.ok is False and outcome.error_code == "unknown_item"


def test_an_arranged_draft_can_be_submitted() -> None:
    run = session()
    reply = arrange(run)
    reasons = [{"item": m["item"], "reason": "Clears the door"} for m in reply["moved"]]

    outcome = run.execute("submit_proposal", {"title": "Clear the door", "explanations": reasons})

    assert outcome.ok and outcome.submission is not None
    # Only moves: nothing removed, resized or added, sizes still as measured.
    assert {op.op for op in outcome.submission.operations} == {"move_item"}
    sizes = {
        i.id: (i.width_mm, i.depth_mm, i.height_mm, i.dimension_source) for i in run.base.items
    }
    assert {
        i.id: (i.width_mm, i.depth_mm, i.height_mm, i.dimension_source)
        for i in run.candidate().items
    } == sizes
