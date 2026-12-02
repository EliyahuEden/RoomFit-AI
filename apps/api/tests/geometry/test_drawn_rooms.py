"""Rooms drawn as any simple polygon: niches, alcoves and walls at an angle.

The checks were always polygon-based; these tests pin down that walls at any
angle, openings on them and furniture against them work end to end.
"""

import math

import pytest
from pydantic import ValidationError

from roomfit.geometry import validate_scene
from roomfit.geometry.models import SceneDocument
from roomfit.geometry.report import IssueCode, Severity
from roomfit.geometry.shapes import make_solid, room_polygon, wall_frame
from roomfit.layout import generate_layouts
from roomfit.layout.placements import wall_placements
from tests.layout.rooms import Json, door, item, scene, window


def corners(*points: tuple[int, int]) -> list[Json]:
    return [{"x_mm": x, "y_mm": y} for x, y in points]


# The example from the brief: 400 x 350 cm with an 80 x 60 cm niche in the top
# wall. The niche is at y 0-600, the main room below it.
NICHE = corners(
    (0, 600), (1600, 600), (1600, 0), (2400, 0), (2400, 600), (4000, 600), (4000, 4100), (0, 4100)
)
# A rectangle with its bottom-right corner cut off at 45 degrees.
ANGLED = corners((0, 0), (4000, 0), (4000, 2000), (3000, 3000), (0, 3000))
DIAGONAL = math.hypot(1000, 1000)


def codes(doc: SceneDocument, severity: Severity = Severity.ERROR) -> set[IssueCode]:
    return {i.code for i in validate_scene(doc).issues if i.severity is severity}


def test_a_wardrobe_fits_in_the_niche() -> None:
    wardrobe = item("wardrobe", "wardrobe", x=2000, y=300, width_mm=780)
    assert codes(scene(NICHE, [wardrobe])) == set()


def test_a_wardrobe_half_in_the_niche_pokes_through_its_side_wall() -> None:
    wardrobe = item("wardrobe", "wardrobe", x=1500, y=300, width_mm=780)
    assert IssueCode.OUT_OF_ROOM in codes(scene(NICHE, [wardrobe]))


def test_a_door_on_an_angled_wall_swings_into_the_room() -> None:
    hinged = door(2, 300, 800)
    assert codes(scene(ANGLED, [], openings=[hinged])) == set()
    # A bed right inside that door blocks its swing.
    frame = wall_frame(scene(ANGLED, []), 2)
    x, y = frame.point(700, 900)
    bed = item("bed", "single_bed", x=round(x), y=round(y), rotation=45)
    assert IssueCode.DOOR_SWING_BLOCKED in codes(scene(ANGLED, [bed], openings=[hinged]))


def test_openings_use_the_true_length_of_an_angled_wall() -> None:
    fits = math.floor(DIAGONAL)
    scene(ANGLED, [], openings=[window(2, 0, fits)])
    with pytest.raises(ValidationError, match=f"does not fit on its {fits} mm wall"):
        scene(ANGLED, [], openings=[window(2, 0, fits + 1)])


def test_pieces_placed_against_an_angled_wall_stay_inside_it() -> None:
    doc = scene(ANGLED, [item("bookcase", "bookcase")])
    room = room_polygon(doc)
    on_diagonal = [p for p in wall_placements(doc.items[0], doc) if p.wall == 2]
    assert on_diagonal
    for placement in on_diagonal:
        shape = make_solid(placement.item).shape
        assert room.buffer(1e-6).contains(shape)
        # Turned to face away from the wall, within a degree.
        assert placement.item.rotation_deg % 90 in (44, 45, 46)
        # And close to it: no more than a few millimetres of gap.
        assert shape.distance(room.exterior) < 3


def test_the_layout_generator_works_in_a_room_with_a_niche() -> None:
    doc = scene(
        NICHE,
        [item("bed", "double_bed"), item("wardrobe", "wardrobe", width_mm=780)],
        openings=[door(4, 200)],
    )
    result = generate_layouts(doc, seed=0, time_limit_s=None)
    assert result.options
    for option in result.options:
        assert codes(option.scene) == set()


@pytest.mark.parametrize(
    "outline",
    [
        corners((0, 0), (4000, 0), (2000, 3000)),  # a triangle
        corners((0, 0), (5000, 0), (5000, 3000), (2500, 4200), (0, 3000)),  # a gable
    ],
)
def test_odd_outlines_validate_and_report_furniture_outside(outline: list[Json]) -> None:
    doc = scene(outline, [item("desk", "desk", x=700, y=2900)])
    assert IssueCode.OUT_OF_ROOM in codes(doc)
