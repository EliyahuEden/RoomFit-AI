"""Pure rules for suggested changes, on random operation lists."""

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from pydantic import TypeAdapter

from roomfit.geometry import SceneDocument
from roomfit.geometry.models import DimensionSource
from roomfit.proposals.compare import scene_changes
from roomfit.proposals.operations import InvalidOperation, Operation, apply_operations
from tests.geometry.test_models import door_dict, item_dict, scene_dict

OPERATIONS: TypeAdapter[list[Operation]] = TypeAdapter(list[Operation])
IDS = st.sampled_from(["a", "b", "c", "new", "ghost", "locked"])
positions = st.integers(0, 3000)
sizes = st.integers(10, 2000)

new_items = IDS.map(
    lambda i: {
        key: value
        for key, value in item_dict(id=i).items()
        if key not in ("dimension_source", "locked")
    }
)
operations = st.one_of(
    st.fixed_dictionaries(
        {
            "op": st.just("move_item"),
            "item_id": IDS,
            "x_mm": positions,
            "y_mm": positions,
            "rotation_deg": st.integers(0, 359),
        }
    ),
    st.fixed_dictionaries({"op": st.just("add_item"), "item": new_items}),
    st.fixed_dictionaries({"op": st.just("remove_item"), "item_id": IDS}),
    st.fixed_dictionaries(
        {
            "op": st.just("set_dimensions"),
            "item_id": IDS,
            "width_mm": sizes,
            "depth_mm": sizes,
            "height_mm": sizes,
        }
    ),
)


def base_scene() -> SceneDocument:
    data = scene_dict(
        item_dict(id="locked", locked=True),
        item_dict(id="a"),
        item_dict(id="b", dimension_source="unconfirmed"),
        item_dict(id="c", access=[{"faces": ["front"], "depth_mm": 600}]),
    )
    data["room"]["openings"] = [door_dict()]
    data["room"]["features_confirmed"] = True
    return SceneDocument.model_validate(data)


@settings(max_examples=600, deadline=None)
@given(st.lists(operations, min_size=1, max_size=6))
def test_no_operation_list_can_weaken_the_checks(raw: list[dict]) -> None:
    base = base_scene()
    untouched = base.model_copy(deep=True)
    try:
        candidate = apply_operations(base, OPERATIONS.validate_python(raw))
    except InvalidOperation:
        assert base == untouched
        return

    assert base == untouched, "the original scene is never modified"
    # Everything that decides what gets checked is identical.
    assert candidate.room == base.room
    assert candidate.obstacles == base.obstacles
    assert candidate.rules == base.rules
    assert candidate.display_unit == base.display_unit

    before = {item.id: item for item in base.items}
    # A locked item comes through every accepted list exactly as it was.
    assert next(i for i in candidate.items if i.id == "locked") == before["locked"]
    for item in candidate.items:
        old = before.get(item.id)
        if item.dimension_source is DimensionSource.USER_CONFIRMED:
            # Confirmation is only ever carried over, never granted: same sizes too.
            assert old is not None and old.dimension_source is DimensionSource.USER_CONFIRMED
            assert (item.width_mm, item.depth_mm, item.height_mm) == (
                old.width_mm,
                old.depth_mm,
                old.height_mm,
            )
        if old is not None:
            assert item.access == old.access


@settings(max_examples=300, deadline=None)
@given(st.lists(operations, min_size=1, max_size=6))
def test_the_change_list_accounts_for_every_difference(raw: list[dict]) -> None:
    base = base_scene()
    try:
        candidate = apply_operations(base, OPERATIONS.validate_python(raw))
    except InvalidOperation:
        return

    changed = {change.item_id for change in scene_changes(base, candidate)}
    before = {item.id: item for item in base.items}
    after = {item.id: item for item in candidate.items}
    differing = {i for i in before.keys() | after.keys() if before.get(i) != after.get(i)}
    # Nothing can differ without being shown to the person deciding.
    assert differing == changed


def test_an_item_cannot_be_swapped_out_under_the_same_id() -> None:
    """Remove and re-add would silently drop the item's access space."""
    base = base_scene()
    replacement = {
        key: value
        for key, value in item_dict(id="c", access=[]).items()
        if key not in ("dimension_source", "locked")
    }
    swap = [{"op": "remove_item", "item_id": "c"}, {"op": "add_item", "item": replacement}]

    with pytest.raises(InvalidOperation, match="already used"):
        apply_operations(base, OPERATIONS.validate_python(swap))


@pytest.mark.parametrize(
    "operation",
    [
        {"op": "move_item", "item_id": "locked", "x_mm": 2000, "y_mm": 2000, "rotation_deg": 0},
        {"op": "remove_item", "item_id": "locked"},
        {
            "op": "set_dimensions",
            "item_id": "locked",
            "width_mm": 500,
            "depth_mm": 500,
            "height_mm": 500,
        },
    ],
    ids=lambda o: o["op"],
)
def test_a_locked_item_cannot_be_touched(operation: dict) -> None:
    with pytest.raises(InvalidOperation, match="locked"):
        apply_operations(base_scene(), OPERATIONS.validate_python([operation]))


LOOK = {
    "family_id": "panel-bed",
    "finish_id": "walnut",
    "color": "#7a5c3e",
    "accent_color": "#2b2b2b",
}


def test_moving_or_resizing_keeps_an_items_look() -> None:
    scene = SceneDocument.model_validate(scene_dict(item_dict(id="a", appearance=LOOK)))
    moved = apply_operations(
        scene,
        OPERATIONS.validate_python(
            [
                {"op": "move_item", "item_id": "a", "x_mm": 1500, "y_mm": 1500, "rotation_deg": 90},
                {
                    "op": "set_dimensions",
                    "item_id": "a",
                    "width_mm": 900,
                    "depth_mm": 2000,
                    "height_mm": 900,
                },
            ]
        ),
    )
    assert moved.items[0].appearance is not None
    assert moved.items[0].appearance.model_dump() == {**LOOK, "model": None}


def test_a_suggested_new_item_may_bring_a_look_but_stays_unconfirmed() -> None:
    new = {k: v for k, v in item_dict(id="new").items() if k not in ("dimension_source", "locked")}
    result = apply_operations(
        base_scene(),
        OPERATIONS.validate_python([{"op": "add_item", "item": {**new, "appearance": LOOK}}]),
    )
    added = next(i for i in result.items if i.id == "new")
    assert added.appearance is not None and added.appearance.family_id == "panel-bed"
    assert added.dimension_source is DimensionSource.UNCONFIRMED
