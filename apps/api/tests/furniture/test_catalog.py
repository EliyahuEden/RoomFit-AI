"""The catalog data: every family can become a valid item, and the file is checked."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from roomfit.furniture import CATALOG, load_catalog
from roomfit.furniture.catalog import CATALOG_FILE
from roomfit.geometry.models import FurnitureItem, ItemKind


def test_the_catalog_has_enough_families_with_variants_and_finishes() -> None:
    assert len(CATALOG.families) >= 12
    assert all(family.variants and family.finishes for family in CATALOG.families)
    assert sum(len(f.variants) > 1 for f in CATALOG.families) >= 12
    # Every kind the engine knows, except "other", has at least one family.
    assert {f.kind for f in CATALOG.families} >= set(ItemKind) - {ItemKind.OTHER}


@pytest.mark.parametrize(
    ("family", "variant"),
    [(f, v) for f in CATALOG.families for v in f.variants],
    ids=lambda x: x.id,
)
def test_every_variant_makes_a_valid_unconfirmed_item(family, variant) -> None:  # type: ignore[no-untyped-def]
    item = FurnitureItem.model_validate(
        {
            "id": "new",
            "name": family.name,
            "kind": family.kind,
            "width_mm": variant.width_mm,
            "depth_mm": variant.depth_mm,
            "height_mm": variant.height_mm,
            "elevation_mm": 0,
            "x_mm": 5000,
            "y_mm": 5000,
            "rotation_deg": 0,
            "dimension_source": "unconfirmed",
            "access": [a.model_dump() for a in family.access],
            "locked": False,
            "appearance": {"family_id": family.id, "finish_id": family.finishes[0]},
        }
    )
    assert item.appearance is not None


def edited(tmp_path: Path, change) -> Path:  # type: ignore[no-untyped-def]
    data = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    change(data)
    path = tmp_path / "catalog.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda d: d["families"][0]["finishes"].append("gold-leaf"), "unknown finishes"),
        (lambda d: d["families"].append(d["families"][0]), "Family ids repeat"),
        (lambda d: d["finishes"].append(d["finishes"][0]), "Finish ids repeat"),
        (
            lambda d: d["families"][0]["variants"].append(d["families"][0]["variants"][0]),
            "variant ids repeat",
        ),
        (
            lambda d: next(f for f in d["families"] if f["kind"] == "rug")["variants"][0].update(
                height_mm=200
            ),
            "at most 50 mm",
        ),
        (lambda d: d["families"][0]["variants"][0].update(width_mm=5), "greater than or equal"),
        (lambda d: d["finishes"][0].update(color="red"), "pattern"),
    ],
)
def test_a_broken_catalog_file_does_not_load(tmp_path: Path, change, message: str) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ValidationError, match=message):
        load_catalog(edited(tmp_path, change))


def test_looks_never_change_a_fit_result() -> None:
    """Every benchmark room, checked plain and with a look on every item it can have."""
    from roomfit.geometry import SceneDocument, validate_scene
    from tests.layout.rooms import ROOMS

    families = {f.kind: f for f in CATALOG.families}
    for room in ROOMS:
        data = room.scene.model_dump(mode="json")
        for item in data["items"]:
            family = families.get(item["kind"])
            if family:
                item["appearance"] = {"family_id": family.id, "finish_id": family.finishes[-1]}
        dressed = SceneDocument.model_validate(data)
        assert dressed != room.scene or not room.scene.items, room.name
        assert validate_scene(dressed) == validate_scene(room.scene), room.name
