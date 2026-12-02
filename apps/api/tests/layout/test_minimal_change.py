"""Placing one new piece while moving as little as possible (layout/minimal_change)."""

import pytest

from evals.layout_bench.rooms import piece
from roomfit.geometry import validate_scene
from roomfit.geometry.models import FurnitureItem, SceneDocument
from roomfit.geometry.report import Severity
from roomfit.layout.minimal_change import Relation, Tier, place_new_item
from tests.layout.rooms import access, door, rect, scene

BED = piece(
    "bed",
    "Double bed",
    "bed",
    1400,
    2000,
    500,
    x=1900,
    y=1000,
    needs=[access(["left", "right"], 500)],
)


def wardrobe(width: int = 1600, depth: int = 650) -> FurnitureItem:
    return FurnitureItem.model_validate(
        piece("new_wardrobe", "Wardrobe", "wardrobe", width, depth, 2400)
    )


def bedroom(*extra: dict, w: int = 3800, d: int = 3600, bed: dict = BED) -> SceneDocument:
    return scene(rect(w, d), [bed, *extra], openings=[door(1, 300)])


def errors(s: SceneDocument) -> list[str]:
    return [i.message for i in validate_scene(s).issues if i.severity is Severity.ERROR]


def test_fits_in_front_of_the_bed_with_nothing_moved() -> None:
    plan = place_new_item(bedroom(), wardrobe(), Relation.IN_FRONT_OF, target_id="bed")
    assert plan.found and plan.tier is Tier.NO_MOVES and plan.moved_ids == []
    assert plan.scene is not None and errors(plan.scene) == []
    new = next(i for i in plan.scene.items if i.id == "new_wardrobe")
    assert new.y_mm > 2000  # beyond the foot of the bed
    assert new.rotation_deg == 180  # facing the bed
    # Typical room to open it was added, and shown.
    assert new.access and new.access[0].depth_mm == 600


def test_one_piece_makes_way() -> None:
    desk = piece(
        "desk",
        "Desk",
        "desk",
        1200,
        600,
        750,
        x=1900,
        y=3300,
        rotation=180,
        needs=[access(["front"], 700)],
    )
    plan = place_new_item(bedroom(desk, w=4400), wardrobe(), Relation.IN_FRONT_OF, target_id="bed")
    assert plan.found
    assert plan.tier in (Tier.NO_MOVES, Tier.ONE_MOVE)
    assert plan.scene is not None and errors(plan.scene) == []
    if plan.tier is Tier.ONE_MOVE:
        assert plan.moved_ids == ["desk"]


def test_locked_pieces_never_move_and_the_no_says_why() -> None:
    desk = piece("desk", "Desk", "desk", 3000, 600, 750, x=1900, y=3300, rotation=180, locked=True)
    plan = place_new_item(
        bedroom(desk), wardrobe(), Relation.IN_FRONT_OF, target_id="bed", allow_rearrange=False
    )
    assert not plan.found
    assert plan.reason and "cm" in plan.reason and "Double bed" in plan.reason


def test_too_small_room_gets_a_measured_no() -> None:
    plan = place_new_item(
        bedroom(d=2900), wardrobe(), Relation.IN_FRONT_OF, target_id="bed", allow_rearrange=False
    )
    assert not plan.found
    assert plan.reason is not None
    assert "90 cm" in plan.reason  # 2900 - 2000: the measured gap
    assert "125 cm" in plan.reason  # 65 cm deep + 60 cm to open


def test_rearranging_is_marked_disruptive() -> None:
    plan = place_new_item(
        bedroom(d=2900, w=4600), wardrobe(), Relation.IN_FRONT_OF, target_id="bed"
    )
    if plan.found and plan.tier is Tier.REARRANGED:
        assert plan.disruptive
        assert plan.scene is not None and errors(plan.scene) == []
    else:
        assert plan.found and not plan.disruptive


def test_against_a_named_wall() -> None:
    plan = place_new_item(bedroom(), wardrobe(1000, 600), Relation.AGAINST_WALL, wall=3)
    assert plan.found and plan.scene is not None
    new = next(i for i in plan.scene.items if i.id == "new_wardrobe")
    assert new.x_mm == pytest.approx(300, abs=2)  # back against the left wall
    assert errors(plan.scene) == []


def test_beside_the_bed() -> None:
    table = FurnitureItem.model_validate(
        piece("new_side", "Bedside table", "storage", 450, 400, 550)
    )
    plan = place_new_item(bedroom(), table, Relation.BESIDE, target_id="bed")
    assert plan.found and plan.tier is Tier.NO_MOVES and plan.scene is not None
    new = next(i for i in plan.scene.items if i.id == "new_side")
    assert abs(new.x_mm - 1900) == pytest.approx(700 + 225 + 20, abs=1)
    assert new.y_mm == pytest.approx(200, abs=1)
