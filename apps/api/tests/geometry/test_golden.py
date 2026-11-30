import json
from pathlib import Path

import pytest

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.footprint import footprint
from roomfit.geometry.models import FurnitureItem
from roomfit.geometry.report import Severity
from roomfit.geometry.upgrade import UnknownSchemaVersion, upgrade_document

FIXTURES = Path(__file__).parents[1] / "fixtures"
GOLDEN = sorted((FIXTURES / "golden").glob("*.json"))
# Scenes and results exactly as schema version 1 recorded them.
VERSION_1 = sorted((FIXTURES / "v1").glob("*.json"))
CONTRACTS = Path(__file__).parents[4] / "contracts"

FIELDS = ("code", "item_ids", "obstacle_ids", "opening_ids", "measured_mm", "measured_deg")


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def sort_key(issue: dict) -> str:
    return json.dumps(issue, sort_keys=True)


def test_fixtures_are_present() -> None:
    # Guards against a glob that silently matches nothing.
    assert len(GOLDEN) >= 60
    assert len(VERSION_1) == 27


@pytest.mark.parametrize("path", GOLDEN, ids=lambda p: p.stem)
def test_golden_scene(path: Path) -> None:
    case = load(path)
    # The scenes are stored as schema 2, so this also exercises that upgrade.
    report = validate_scene(SceneDocument.model_validate(upgrade_document(case["scene"])))

    actual = [{field: i.model_dump(mode="json")[field] for field in FIELDS} for i in report.issues]
    expected = case["expected"]
    assert sorted(actual, key=sort_key) == sorted(expected["issues"], key=sort_key)
    assert sorted(s.check.value for s in report.checks_not_performed) == sorted(
        expected["not_performed"]
    )
    assert report.status.value == expected["status"]


@pytest.mark.parametrize("path", VERSION_1, ids=lambda p: p.stem)
def test_upgraded_version_1_scene_keeps_every_failure(path: Path) -> None:
    case = load(path)
    original = json.dumps(case["scene"])

    upgraded = upgrade_document(case["scene"])
    report = validate_scene(SceneDocument.model_validate(upgraded))

    errors = sorted(
        (i.code.value, i.item_ids, i.measured_mm)
        for i in report.issues
        if i.severity is Severity.ERROR
    )
    expected = sorted(
        (i["code"], i["item_ids"], i["measured_mm"])
        for i in case["expected"]["issues"]
        if i["code"] != "dimensions_unconfirmed"
    )
    assert errors == expected
    assert report.status.value == case["expected"]["status"]
    assert json.dumps(case["scene"]) == original, "the stored document must not be mutated"


def test_upgrade_invents_nothing() -> None:
    upgraded = upgrade_document(load(FIXTURES / "v1" / "rect_single_inside.json")["scene"])

    assert upgraded["room"]["openings"] == []
    assert upgraded["room"]["features_confirmed"] is False
    assert upgraded["obstacles"] == []
    assert upgraded["items"][0]["access"] == []
    assert upgraded["items"][0]["elevation_mm"] == 0


def test_upgrade_leaves_current_documents_alone() -> None:
    current = upgrade_document(load(GOLDEN[0])["scene"])
    assert upgrade_document(current) == current


def test_version_2_upgrade_locks_nothing() -> None:
    stored = load(FIXTURES / "golden" / "valid_complete_bedroom.json")["scene"]
    upgraded = upgrade_document(stored)

    assert stored["schema_version"] == 2 and upgraded["schema_version"] == 3
    assert [item["locked"] for item in upgraded["items"]] == [False, False]
    without = [{k: v for k, v in item.items() if k != "locked"} for item in upgraded["items"]]
    assert without == stored["items"]


@pytest.mark.parametrize("version", [0, 4, None, "2"])
def test_upgrade_rejects_unknown_versions(version: object) -> None:
    with pytest.raises(UnknownSchemaVersion):
        upgrade_document({"schema_version": version})


@pytest.mark.parametrize("case", load(CONTRACTS / "footprint-cases.json"), ids=lambda c: c["name"])
def test_footprint_contract(case: dict) -> None:
    item = FurnitureItem(
        id="x",
        name="x",
        kind="other",
        height_mm=100,
        elevation_mm=0,
        dimension_source="user_confirmed",
        access=[],
        locked=False,
        **{k: float(v) if k in ("x_mm", "y_mm") else v for k, v in case["item"].items()},
    )
    actual = [coordinate for corner in footprint(item) for coordinate in corner]
    expected = [coordinate for corner in case["corners"] for coordinate in corner]
    assert actual == pytest.approx(expected, abs=1e-5)
