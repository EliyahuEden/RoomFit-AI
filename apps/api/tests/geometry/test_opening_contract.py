"""The web client draws doors with its own copy of this geometry; both use these vectors."""

import json
from pathlib import Path

import pytest

from roomfit.geometry import SceneDocument
from roomfit.geometry.checks.doors import swing_sector
from roomfit.geometry.shapes import wall_frame
from tests.geometry.test_models import door_dict, scene_dict

CASES = json.loads(
    (Path(__file__).parents[4] / "contracts" / "opening-cases.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_door_geometry_contract(case: dict) -> None:
    data = scene_dict()
    data["room"]["vertices"] = [{"x_mm": x, "y_mm": y} for x, y in case["room"]]
    data["room"]["openings"] = [
        door_dict(**{k: case[k] for k in ("wall_index", "offset_mm", "width_mm", "hinge")})
    ]
    scene = SceneDocument.model_validate(data)
    door = scene.room.openings[0]

    outline = list(swing_sector(wall_frame(scene, door.wall_index), door, 90).exterior.coords)

    assert list(outline[0]) == pytest.approx(case["hinge_point"], abs=1e-6)
    assert list(outline[1]) == pytest.approx(case["closed_tip"], abs=1e-6)
    # The last distinct point; shapely repeats the first to close the ring.
    assert list(outline[-2]) == pytest.approx(case["open_tip_90"], abs=1e-6)
