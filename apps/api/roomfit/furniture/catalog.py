import json
from enum import StrEnum
from pathlib import Path
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from roomfit.geometry.models import (
    MAX_ACCESS_REQUIREMENTS,
    MAX_RUG_HEIGHT_MM,
    AccessRequirement,
    CatalogId,
    FootprintLength,
    HeightLength,
    ItemKind,
    Name,
)

CATALOG_FILE = Path(__file__).with_name("catalog.json")

Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-f]{6}$")]


class _Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class FinishMaterial(StrEnum):
    WOOD = "wood"
    PAINT = "paint"
    FABRIC = "fabric"
    METAL = "metal"


class Category(StrEnum):
    BEDROOM = "bedroom"
    LIVING = "living"
    DINING = "dining"
    OFFICE = "office"
    STORAGE = "storage"
    DECOR = "decor"


class Style(StrEnum):
    MINIMAL = "minimal"
    WARM = "warm"
    CLASSIC = "classic"


class Finish(_Model):
    id: CatalogId
    name: Name
    material: FinishMaterial
    color: Color


class Variant(_Model):
    id: CatalogId
    name: Name
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength


class Family(_Model):
    id: CatalogId
    name: Name
    kind: ItemKind
    # Which parametric model draws it. Unknown shapes draw as a plain box.
    shape: CatalogId
    category: Category
    styles: list[Style] = Field(min_length=1)
    # The first finish is the default.
    finishes: list[CatalogId] = Field(min_length=1)
    # Suggested planning space, copied onto new items; the user can change it.
    access: list[AccessRequirement] = Field(max_length=MAX_ACCESS_REQUIREMENTS)
    variants: list[Variant] = Field(min_length=1)

    @model_validator(mode="after")
    def _check(self) -> Self:
        if len({v.id for v in self.variants}) != len(self.variants):
            raise ValueError(f"{self.id}: variant ids repeat.")
        if len(set(self.finishes)) != len(self.finishes):
            raise ValueError(f"{self.id}: finishes repeat.")
        if self.kind is ItemKind.RUG and any(
            v.height_mm > MAX_RUG_HEIGHT_MM for v in self.variants
        ):
            raise ValueError(f"{self.id}: a rug is at most {MAX_RUG_HEIGHT_MM} mm thick.")
        return self


class Catalog(_Model):
    version: Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    finishes: list[Finish]
    families: list[Family]

    @model_validator(mode="after")
    def _check(self) -> Self:
        finish_ids = {f.id for f in self.finishes}
        if len(finish_ids) != len(self.finishes):
            raise ValueError("Finish ids repeat.")
        if len({f.id for f in self.families}) != len(self.families):
            raise ValueError("Family ids repeat.")
        for family in self.families:
            unknown = set(family.finishes) - finish_ids
            if unknown:
                raise ValueError(f"{family.id}: unknown finishes {sorted(unknown)}.")
        return self

    def family(self, family_id: str) -> Family | None:
        return next((f for f in self.families if f.id == family_id), None)


def load_catalog(path: Path = CATALOG_FILE) -> Catalog:
    return Catalog.model_validate(json.loads(path.read_text(encoding="utf-8")))


CATALOG = load_catalog()
