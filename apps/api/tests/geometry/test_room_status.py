"""How a room's shape was obtained, how it looks, and comparing it to the measured room."""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.compare import compare_rooms, delta_e76
from roomfit.geometry.models import Room
from roomfit.geometry.report import FitStatus, IssueCode
from roomfit.geometry.upgrade import upgrade_document

GOLDEN = Path(__file__).parents[1] / "fixtures" / "golden"


def bedroom(**room: Any) -> SceneDocument:
    document = upgrade_document(
        json.loads((GOLDEN / "valid_complete_bedroom.json").read_text("utf-8"))["scene"]
    )
    document["room"].update(room)
    return SceneDocument.model_validate(document)


def room(
    points: list[tuple[int, int]], openings: list[dict[str, Any]] | None = None, **extra: Any
) -> Room:
    return Room.model_validate(
        {
            "vertices": [{"x_mm": x, "y_mm": y} for x, y in points],
            "ceiling_height_mm": extra.pop("ceiling", 2500),
            "openings": openings or [],
            "features_confirmed": True,
            **extra,
        }
    )


def door(wall: int, offset: int, name: str = "Door") -> dict[str, Any]:
    return {
        "kind": "door",
        "id": name.lower().replace(" ", "-"),
        "name": name,
        "wall_index": wall,
        "offset_mm": offset,
        "width_mm": 800,
        "height_mm": 2000,
        "door_type": "hinged",
        "hinge": "near",
        "swing": "inward",
        "open_angle_deg": 90,
        "track_depth_mm": 0,
    }


@pytest.mark.parametrize(
    ("status", "estimated"),
    [("estimated", True), ("calibrated", True), ("measured", False)],
)
def test_status_and_the_estimate_flag_must_agree(status: str, estimated: bool) -> None:
    assert bedroom(geometry_status=status, size_estimated=estimated).room.geometry_status == status
    with pytest.raises(ValidationError, match="measured room"):
        bedroom(geometry_status=status, size_estimated=not estimated)


def test_a_calibrated_room_is_never_called_a_fit_and_says_why() -> None:
    report = validate_scene(bedroom(geometry_status="calibrated", size_estimated=True))
    assert report.status is FitStatus.PARTIALLY_VERIFIED
    [issue] = report.issues
    assert issue.code is IssueCode.ROOM_SIZE_ESTIMATED and "one measured wall" in issue.message
    assert validate_scene(bedroom(geometry_status="measured", size_estimated=False)).status is (
        FitStatus.VALID
    )


def test_how_a_room_looks_never_changes_the_fit() -> None:
    texture = {"texture_id": str(uuid.uuid4()), "tile_width_mm": 600, "tile_height_mm": 600}
    looked = bedroom(look={"walls": {"color": "#e9e2d6"}, "floor": {"color": "#a17c57", **texture}})
    assert validate_scene(looked) == validate_scene(bedroom())


@pytest.mark.parametrize(
    "surface",
    [
        {"texture_id": str(uuid.uuid4())},
        {"tile_width_mm": 600, "tile_height_mm": 600},
        {"color": "#E9E2D6"},
    ],
    ids=["texture-without-size", "size-without-texture", "upper-case-colour"],
)
def test_bad_surfaces_are_refused(surface: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        bedroom(look={"floor": surface})


def test_the_same_room_compares_as_identical() -> None:
    measured = room(
        [(0, 0), (4000, 0), (4000, 3000), (0, 3000)],
        [door(3, 500)],
        look={"walls": {"color": "#e9e2d6"}},
    )
    result = compare_rooms(measured, measured)
    assert result.shape.iou == pytest.approx(1)
    assert result.shape.area_error_pct == 0 and result.shape.mean_wall_error_mm == 0
    assert [e.error_mm for e in result.shape.opening_errors] == [0]
    assert result.appearance.walls_delta_e == 0 and result.appearance.floor_delta_e is None


def test_a_turned_and_moved_estimate_still_lines_up() -> None:
    measured = room([(0, 0), (4000, 0), (4000, 3000), (0, 3000)], [door(0, 1000)])
    # The same room drawn starting from another corner, turned a quarter.
    estimate = room([(500, 500), (3500, 500), (3500, 4500), (500, 4500)], [door(1, 1000)])
    result = compare_rooms(estimate, measured)
    assert result.shape.iou == pytest.approx(1, abs=0.01)
    assert result.shape.wall_errors_mm == [0, 0, 0, 0]
    assert result.shape.missed_openings == []


def test_errors_are_measured_not_hidden() -> None:
    measured = room(
        [(0, 0), (4000, 0), (4000, 3000), (0, 3000)], [door(0, 1000, "Door A")], ceiling=2600
    )
    estimate = room([(0, 0), (4400, 0), (4400, 3300), (0, 3300)], [], ceiling=2500)
    result = compare_rooms(estimate, measured)
    assert result.shape.area_error_pct == pytest.approx(21)
    assert result.shape.iou == pytest.approx(1 / 1.21, abs=0.01)
    assert sorted(result.shape.wall_errors_mm or []) == [300, 300, 400, 400]
    assert result.shape.ceiling_error_mm == -100
    assert result.shape.missed_openings == ["Door A"]


def test_rooms_with_different_corner_counts_still_get_an_overlap() -> None:
    measured = room([(0, 0), (4000, 0), (4000, 3000), (0, 3000)])
    estimate = room([(0, 0), (4000, 0), (4000, 1500), (3000, 1500), (3000, 3000), (0, 3000)])
    result = compare_rooms(estimate, measured)
    assert result.shape.wall_errors_mm is None
    # Centres are matched, so a missing corner costs more than its area alone.
    assert 0.7 < result.shape.iou < 0.875


def test_colour_difference() -> None:
    assert delta_e76("#ffffff", "#ffffff") == 0
    assert delta_e76("#000000", "#ffffff") == pytest.approx(100, abs=0.1)
    assert delta_e76("#e9e2d6", "#e7e0d4") < 2.3
