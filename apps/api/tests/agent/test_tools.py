"""What a model can and cannot do through its tools."""

import itertools
import json

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from roomfit.agent.tools import TOOL_DEFINITIONS, CandidateSession, ToolOutcome
from roomfit.geometry import SceneDocument
from roomfit.proposals.operations import apply_operations
from tests.geometry.test_models import door_dict, item_dict, scene_dict

BED = "11111111-aaaa-4000-8000-000000000001"
DESK = "11111111-aaaa-4000-8000-000000000002"


def base_scene() -> SceneDocument:
    data = scene_dict(
        item_dict(id=BED, name="Bed", locked=True, x_mm=700, y_mm=1000),
        item_dict(id=DESK, name="Desk", x_mm=700, y_mm=1000),
    )
    data["room"]["openings"] = [door_dict()]
    return SceneDocument.model_validate(data)


def session() -> CandidateSession:
    counter = itertools.count(1)
    return CandidateSession(base_scene(), new_id=lambda: f"added-{next(counter)}")


def call(run: CandidateSession, tool: str, /, **args: object) -> ToolOutcome:
    return run.execute(tool, args)


def body(outcome: ToolOutcome) -> dict:
    return json.loads(outcome.content)


SOFA = {
    "name": "Sofa",
    "kind": "sofa",
    "width_mm": 1600,
    "depth_mm": 800,
    "height_mm": 800,
    "x_mm": 3000,
    "y_mm": 2500,
    "rotation_deg": 0,
}


def test_there_is_no_tool_that_saves_removes_or_resizes() -> None:
    names = {tool["name"] for tool in TOOL_DEFINITIONS}
    assert names == {
        "get_room_scene",
        "check_fit",
        "move_furniture",
        "rotate_furniture",
        "add_furniture",
        # Moves only: tests/agent/test_arrange_tool.py checks it never removes or resizes.
        "arrange_furniture",
        # Adds one piece and moves at most what makes way: test_place_tool.py.
        "place_new_furniture",
        "start_over",
        "submit_proposal",
    }


@pytest.mark.parametrize("tool", TOOL_DEFINITIONS, ids=lambda t: t["name"])
def test_definitions_follow_strict_schema_rules(tool: dict) -> None:
    unsupported = {"minimum", "maximum", "multipleOf", "minLength", "maxLength", "oneOf"}

    def walk(node: object) -> None:
        if isinstance(node, dict):
            assert not unsupported & node.keys()
            if node.get("type") == "object":
                assert node["additionalProperties"] is False
                assert sorted(node["required"]) == sorted(node["properties"])
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    assert tool["strict"] is True
    walk(tool["input_schema"])


def test_the_model_sees_aliases_and_no_database_ids() -> None:
    text = call(session(), "get_room_scene").content

    assert BED not in text and DESK not in text and "door" in text
    furniture = json.loads(text)["furniture"]
    assert [(f["item"], f["name"], f["locked"]) for f in furniture] == [
        ("f1", "Bed", True),
        ("f2", "Desk", False),
    ]


def test_moving_changes_only_the_draft_and_reports_the_fit() -> None:
    run = session()

    outcome = call(run, "move_furniture", item="f2", x_mm=3000, y_mm=400)

    assert outcome.ok
    # The desk overlapped the bed and also stood in the door's swing.
    fixed = sorted(p["problem"] for p in body(outcome)["fixed_by_draft"])
    assert fixed == ["door_swing_blocked", "item_overlap"]
    assert run.base == base_scene()
    [operation] = run.operations
    assert (operation.op, operation.item_id) == ("move_item", DESK)  # type: ignore[union-attr]


def test_repeated_moves_collapse_and_returning_home_is_no_change() -> None:
    run = session()
    for x in (3000, 3100, 3200):
        call(run, "move_furniture", item="f2", x_mm=x, y_mm=400)
    call(run, "rotate_furniture", item="f2", rotation_deg=90)
    assert len(run.operations) == 1

    call(run, "rotate_furniture", item="f2", rotation_deg=0)
    call(run, "move_furniture", item="f2", x_mm=700, y_mm=1000)

    assert run.operations == []


@pytest.mark.parametrize(
    ("name", "args"),
    [
        ("move_furniture", {"item": "f1", "x_mm": 3000, "y_mm": 400}),
        ("rotate_furniture", {"item": "f1", "rotation_deg": 90}),
        ("move_furniture", {"item": "f1", "x_mm": 700, "y_mm": 1000}),
    ],
)
def test_a_locked_item_is_refused_and_the_draft_is_untouched(name: str, args: dict) -> None:
    run = session()

    outcome = run.execute(name, args)

    assert not outcome.ok and outcome.error_code == "not_allowed"
    assert run.operations == []


@pytest.mark.parametrize(
    ("name", "args", "code"),
    [
        ("apply_scene_proposal", {}, "unknown_tool"),
        ("remove_furniture", {"item": "f2"}, "unknown_tool"),
        ("set_furniture_dimensions", {"item": "f2", "width_mm": 100}, "unknown_tool"),
        ("get_room_scene", {"project_id": "someone-else"}, "invalid_arguments"),
        ("move_furniture", {"item": DESK, "x_mm": 1, "y_mm": 1}, "invalid_arguments"),
        ("move_furniture", {"item": "f9", "x_mm": 1, "y_mm": 1}, "unknown_item"),
        ("move_furniture", {"item": "f2", "x_mm": "3000", "y_mm": 1}, "invalid_arguments"),
        ("move_furniture", {"item": "f2", "x_mm": 10.25, "y_mm": 1}, "invalid_arguments"),
        ("move_furniture", {"item": "f2", "x_mm": 1e12, "y_mm": 1}, "invalid_arguments"),
        ("move_furniture", {"item": "f2", "x_mm": 1}, "invalid_arguments"),
        ("move_furniture", "move the desk", "invalid_arguments"),
        ("move_furniture", None, "invalid_arguments"),
        ("rotate_furniture", {"item": "f2", "rotation_deg": 360}, "invalid_arguments"),
        ("add_furniture", {**SOFA, "dimension_source": "user_confirmed"}, "invalid_arguments"),
        ("add_furniture", {**SOFA, "locked": True}, "invalid_arguments"),
        ("add_furniture", {**SOFA, "kind": "rug"}, "not_allowed"),
        ("add_furniture", {**SOFA, "width_mm": -5}, "invalid_arguments"),
        ("submit_proposal", {"title": "x", "explanations": []}, "invalid_arguments"),
        (
            "submit_proposal",
            {"title": "x", "explanations": [{"item": "f2", "reason": "r"}]},
            "nothing_to_submit",
        ),
    ],
)
def test_bad_calls_come_back_as_errors_and_change_nothing(
    name: str, args: object, code: str
) -> None:
    run = session()

    outcome = run.execute(name, args)

    assert (outcome.ok, outcome.error_code) == (False, code), outcome.content
    assert run.operations == [] and outcome.submission is None
    assert "Traceback" not in outcome.content


def test_added_furniture_is_unconfirmed_and_can_then_be_moved() -> None:
    run = session()
    added = call(run, "add_furniture", **SOFA)
    assert body(added)["item"] == "n1"

    call(run, "move_furniture", item="n1", x_mm=2500, y_mm=2500)

    [operation] = run.operations
    assert operation.op == "add_item"
    item = next(i for i in run.candidate().items if i.id == "added-1")
    assert (item.x_mm, item.dimension_source.value, item.locked) == (2500, "unconfirmed", False)


def test_the_number_of_added_items_is_limited() -> None:
    run = session()
    for n in range(5):
        assert call(run, "add_furniture", **{**SOFA, "x_mm": 100 * n}).ok

    assert call(run, "add_furniture", **SOFA).error_code == "limit"


def test_start_over_discards_the_draft_and_its_aliases() -> None:
    run = session()
    call(run, "add_furniture", **SOFA)
    call(run, "move_furniture", item="f2", x_mm=3000, y_mm=400)

    call(run, "start_over")

    assert run.operations == []
    assert call(run, "move_furniture", item="n1", x_mm=1, y_mm=1).error_code == "unknown_item"


def explain(*pairs: tuple[str, str]) -> list[dict]:
    return [{"item": item, "reason": reason} for item, reason in pairs]


def test_submission_needs_a_reason_for_every_change_and_only_those() -> None:
    run = session()
    call(run, "move_furniture", item="f2", x_mm=3000, y_mm=400)
    call(run, "add_furniture", **SOFA)

    missing = call(run, "submit_proposal", title="t", explanations=explain(("f2", "clear")))
    extra = call(
        run,
        "submit_proposal",
        title="t",
        explanations=explain(("f2", "a"), ("n1", "b"), ("f1", "c")),
    )
    good = call(
        run, "submit_proposal", title="Tidy", explanations=explain(("f2", "a"), ("n1", "b"))
    )

    assert missing.error_code == "missing_explanation" and "n1" in missing.content
    assert extra.error_code == "wrong_explanation"
    assert good.submission is not None
    assert good.submission.reasons == {DESK: "a", "added-1": "b"}
    assert good.submission.operations == run.operations


names = st.sampled_from([t["name"] for t in TOOL_DEFINITIONS] + ["apply", "delete"])
values = st.one_of(
    st.none(),
    st.booleans(),
    st.integers(-(10**9), 10**9),
    st.floats(allow_nan=True, allow_infinity=True),
    st.text(max_size=20),
    st.sampled_from(["f1", "f2", "n1", "bed", "sofa"]),
)
arguments = st.dictionaries(
    st.sampled_from(
        [
            "item",
            "x_mm",
            "y_mm",
            "rotation_deg",
            "name",
            "kind",
            "width_mm",
            "depth_mm",
            "height_mm",
            "title",
            "explanations",
            "project_id",
            "locked",
        ]
    ),
    values,
    max_size=8,
)


@settings(max_examples=300, deadline=None)
@given(st.lists(st.tuples(names, arguments), max_size=8))
def test_no_sequence_of_calls_can_crash_or_touch_what_is_protected(
    calls: list[tuple[str, dict]],
) -> None:
    run = session()
    for name, args in calls:
        run.execute(name, args)

    if run.operations:
        candidate = apply_operations(run.base, run.operations)
        assert candidate.room == run.base.room
        assert candidate.obstacles == run.base.obstacles
        assert candidate.rules == run.base.rules
        assert candidate.items[0] == run.base.items[0]  # the locked bed
    assert run.base == base_scene()
