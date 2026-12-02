import pytest
from pydantic import ValidationError

from roomfit.geometry import SceneDocument
from roomfit.geometry.models import Room, room_shape_problem


@pytest.mark.parametrize(
    "points",
    [
        [(0, 0), (4000, 0), (4000, 3000), (0, 3000)],
        [(0, 0), (0, 3000), (4000, 3000), (4000, 0)],  # opposite winding
        [(0, 0), (2500, 0), (2500, 1200), (4000, 1200), (4000, 3000), (0, 3000)],
        # Drawn rooms: a wall at an angle, a triangle, and a niche in the top wall.
        [(0, 0), (4000, 0), (3500, 3000), (0, 3000)],
        [(0, 0), (4000, 0), (0, 3000)],
        [
            (0, 0),
            (1600, 0),
            (1600, -600),
            (2400, -600),
            (2400, 0),
            (4000, 0),
            (4000, 3500),
            (0, 3500),
        ],
        # A chimney breast with 100 mm returns.
        [
            (0, 0),
            (1800, 0),
            (1800, 100),
            (2200, 100),
            (2200, 0),
            (4000, 0),
            (4000, 3000),
            (0, 3000),
        ],
    ],
)
def test_supported_outlines(points: list[tuple[int, int]]) -> None:
    assert room_shape_problem(points) is None


@pytest.mark.parametrize(
    ("points", "reason"),
    [
        ([(0, 0), (4000, 0)], "between 3 and 64 corners"),
        ([(i * 10, (i % 2) * 10) for i in range(65)], "between 3 and 64 corners"),
        ([(0, 0), (200, 0), (200, 3000), (0, 3000)], "at least 300 mm across"),
        ([(0, 0), (4000, 0), (4000, 50), (4050, 50), (4050, 3000), (0, 3000)], "at least 100 mm"),
        # Nearly straight: a kink of a fraction of a degree is a drawing slip.
        ([(0, 0), (2000, 5), (4000, 0), (4000, 3000), (0, 3000)], "turn at every corner"),
        ([(0, 0), (4000, 0), (4000, 0), (0, 0)], "at least"),
        (
            [(0, 0), (2000, 0), (4000, 0), (4000, 3000), (2000, 3000), (0, 3000)],
            "turn at every corner",
        ),
        (
            [(0, 0), (3000, 0), (3000, 2000), (1000, 2000), (1000, -1000), (0, -1000)],
            "cross or touch",
        ),
    ],
)
def test_rejected_outlines(points: list[tuple[int, int]], reason: str) -> None:
    problem = room_shape_problem(points)
    assert problem is not None and reason in problem


def room_dict() -> dict:
    corners = [(0, 0), (4000, 0), (4000, 3000), (0, 3000)]
    return {
        "vertices": [{"x_mm": x, "y_mm": y} for x, y in corners],
        "ceiling_height_mm": 2600,
        "openings": [],
        "features_confirmed": False,
    }


def item_dict(**overrides: object) -> dict:
    return {
        "id": "a",
        "name": "Desk",
        "kind": "desk",
        "width_mm": 1400,
        "depth_mm": 700,
        "height_mm": 750,
        "x_mm": 1000,
        "y_mm": 1000,
        "rotation_deg": 0,
        "dimension_source": "user_confirmed",
        "elevation_mm": 0,
        "access": [],
        "locked": False,
        **overrides,
    }


def scene_dict(*items: dict) -> dict:
    return {
        "schema_version": 3,
        "display_unit": "cm",
        "room": room_dict(),
        "items": list(items),
        "obstacles": [],
        "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100},
    }


@pytest.mark.parametrize(
    "overrides",
    [
        {"width_mm": 0},
        {"width_mm": -100},
        {"width_mm": 1400.5},
        {"width_mm": "1400"},
        {"depth_mm": None},
        {"height_mm": 99_999},
        {"rotation_deg": 360},
        {"x_mm": 1000.25},
        {"locked": "yes"},
        {"locked": None},
        {"x_mm": "1000"},
        {"elevation_mm": -1},
        {"access": [{"faces": [], "depth_mm": 600}]},
        {"access": [{"faces": ["front", "front"], "depth_mm": 600}]},
        {"access": [{"faces": ["top"], "depth_mm": 600}]},
        {"access": [{"faces": ["front"], "depth_mm": 0}]},
        {"kind": "rug", "height_mm": 400},
        {"kind": "rug", "height_mm": 10, "elevation_mm": 500},
        {"name": "   "},
        {"id": "../etc"},
        {"surprise": 1},
    ],
)
def test_bad_item_values_are_rejected(overrides: dict) -> None:
    with pytest.raises(ValidationError):
        SceneDocument.model_validate(scene_dict(item_dict(**overrides)))


def test_missing_measurement_is_rejected_not_guessed() -> None:
    item = item_dict()
    del item["depth_mm"]
    with pytest.raises(ValidationError, match="depth_mm"):
        SceneDocument.model_validate(scene_dict(item))


def test_duplicate_ids_are_rejected() -> None:
    with pytest.raises(ValidationError, match="unique"):
        SceneDocument.model_validate(scene_dict(item_dict(), item_dict()))


def test_item_cap() -> None:
    too_many = [item_dict(id=f"i{n}") for n in range(201)]
    with pytest.raises(ValidationError):
        SceneDocument.model_validate(scene_dict(*too_many))


def test_ceiling_height_has_a_floor() -> None:
    with pytest.raises(ValidationError):
        Room.model_validate({**room_dict(), "ceiling_height_mm": 100})


def door_dict(**overrides: object) -> dict:
    return {
        "kind": "door",
        "id": "door",
        "name": "Door",
        "wall_index": 0,
        "offset_mm": 1000,
        "width_mm": 900,
        "height_mm": 2000,
        "door_type": "hinged",
        "hinge": "near",
        "swing": "inward",
        "open_angle_deg": 90,
        "track_depth_mm": 0,
        **overrides,
    }


def window_dict(**overrides: object) -> dict:
    return {
        "kind": "window",
        "id": "window",
        "name": "Window",
        "wall_index": 0,
        "offset_mm": 2500,
        "width_mm": 1000,
        "height_mm": 1200,
        "sill_height_mm": 900,
        **overrides,
    }


def with_openings(*openings: dict) -> dict:
    scene = scene_dict()
    scene["room"]["openings"] = list(openings)
    return scene


def test_openings_that_fit_are_accepted() -> None:
    SceneDocument.model_validate(with_openings(door_dict(), window_dict()))


@pytest.mark.parametrize(
    ("openings", "reason"),
    [
        ([door_dict(wall_index=5)], "does not exist"),
        ([door_dict(offset_mm=3200)], "does not fit"),
        ([door_dict(height_mm=2700)], "above the ceiling"),
        ([window_dict(sill_height_mm=1500)], "above the ceiling"),
        ([door_dict(), window_dict(offset_mm=1899)], "overlaps"),
        (
            [door_dict(offset_mm=100, door_type="sliding", hinge="near", track_depth_mm=80)],
            "no wall to slide",
        ),
        ([door_dict(), window_dict(id="door")], "unique"),
        ([door_dict(door_type="revolving")], "door_type"),
    ],
)
def test_impossible_openings_are_rejected(openings: list[dict], reason: str) -> None:
    with pytest.raises(ValidationError, match=reason):
        SceneDocument.model_validate(with_openings(*openings))


def test_openings_may_meet_end_to_end() -> None:
    SceneDocument.model_validate(with_openings(door_dict(), window_dict(offset_mm=1900)))
