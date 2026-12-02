"""The assistant's place_new_furniture tool: smallest change first, a measured no."""

import itertools
import json
from typing import Any

from roomfit.agent.tools import CandidateSession
from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.report import Severity
from tests.layout.test_minimal_change import bedroom, piece


def session(room: SceneDocument) -> CandidateSession:
    counter = itertools.count(1)
    return CandidateSession(room, new_id=lambda: f"added-{next(counter)}")


def place(run: CandidateSession, **changes: Any) -> dict[str, Any]:
    args = {
        "name": "Wardrobe",
        "kind": "wardrobe",
        "width_mm": 1600,
        "depth_mm": 650,
        "height_mm": 2400,
        "relation": "in_front_of",
        "target": "f1",
        "wall": -1,
        "allow_rearrange": False,
    } | changes
    outcome = run.execute("place_new_furniture", args)
    return {"ok": outcome.ok, "error": outcome.error_code, **json.loads(outcome.content)}


def errors(run: CandidateSession) -> int:
    return sum(i.severity is Severity.ERROR for i in validate_scene(run.candidate()).issues)


def test_the_brief_example_adds_a_wardrobe_in_front_of_the_bed_and_moves_nothing() -> None:
    run = session(bedroom())
    reply = place(run)
    assert reply["ok"] and reply["placed"] is True
    assert reply["moved_to_make_way"] == [] and reply["disruptive"] is False
    assert reply["conflict_count"] == 0 and errors(run) == 0
    assert reply["room_to_use_it"] == [{"faces": ["front"], "depth_mm": 600}]
    [op] = run.operations
    assert op.op == "add_item"
    # A model-sized piece is never marked as measured.
    added = next(i for i in run.candidate().items if i.id == "added-1")
    assert added.dimension_source == "unconfirmed"
    # It can be submitted with a reason for the new piece.
    submitted = run.execute(
        "submit_proposal",
        {
            "title": "Wardrobe at the foot of the bed",
            "explanations": [{"item": reply["item"], "reason": "Room to open it"}],
        },
    )
    assert submitted.ok


def test_when_it_does_not_fit_the_draft_is_unchanged_and_the_reply_measures_why() -> None:
    run = session(bedroom(d=2900))
    reply = place(run)
    assert reply["ok"] and reply["placed"] is False
    assert "90 cm" in reply["why"] and "125 cm" in reply["why"]
    assert run.operations == []


def test_locked_pieces_stay_and_one_piece_makes_way() -> None:
    desk = piece("desk", "Desk", "desk", 1200, 600, 750, x=1900, y=3300, rotation=180)
    lamp = piece("lamp", "Floor lamp", "other", 300, 300, 1600, x=3500, y=3300, locked=True)
    run = session(bedroom(desk, lamp, w=4400))
    reply = place(run)
    assert reply["placed"] is True
    moved = {m["item"] for m in reply["moved_to_make_way"]}
    assert "f3" not in moved and "f1" not in moved  # the locked lamp, and the bed itself
    assert len(moved) <= 1 and errors(run) == 0


def test_a_rearrangement_is_only_tried_when_allowed_and_is_flagged() -> None:
    small = bedroom(d=2900, w=4600)
    run = session(small)
    reply = place(run, allow_rearrange=True)
    if reply["placed"] and reply["pieces_moved"] >= 3:
        assert reply["disruptive"] is True
    assert errors(run) == 0


def test_bad_requests_are_refused() -> None:
    run = session(bedroom())
    assert place(run, target="")["error"] == "invalid_arguments"
    assert place(run, relation="against_wall", target="", wall=9)["error"] == "invalid_arguments"
    assert place(run, target="f42")["error"] == "unknown_item"
    assert run.operations == []


def test_against_a_wall_without_a_target() -> None:
    run = session(bedroom())
    reply = place(run, relation="against_wall", target="", wall=3, width_mm=1000, depth_mm=600)
    assert reply["placed"] is True and errors(run) == 0
