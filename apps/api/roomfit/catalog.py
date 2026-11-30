"""Generic starting sizes. They describe no real product.

Items created from these are marked `unconfirmed` until the user measures
their own furniture and confirms the numbers. The access space is a suggested
planning preference the user can change or remove. It is not a standard.
"""

from pydantic import BaseModel, ConfigDict

from roomfit.geometry.models import AccessRequirement, Face, ItemKind


class FurnitureTemplate(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    id: str
    name: str
    kind: ItemKind
    width_mm: int
    depth_mm: int
    height_mm: int
    access: list[AccessRequirement] = []


def _t(
    template_id: str,
    name: str,
    kind: ItemKind,
    width: int,
    depth: int,
    height: int,
    *access: AccessRequirement,
) -> FurnitureTemplate:
    return FurnitureTemplate(
        id=template_id,
        name=name,
        kind=kind,
        width_mm=width,
        depth_mm=depth,
        height_mm=height,
        access=list(access),
    )


def _front(depth: int) -> AccessRequirement:
    return AccessRequirement(faces=[Face.FRONT], depth_mm=depth)


_EITHER_SIDE = AccessRequirement(faces=[Face.LEFT, Face.RIGHT], depth_mm=600)

TEMPLATES = [
    _t("double-bed", "Double bed", ItemKind.BED, 1400, 2000, 500, _EITHER_SIDE),
    _t("single-bed", "Single bed", ItemKind.BED, 900, 2000, 500, _EITHER_SIDE),
    _t("wardrobe", "Tall wardrobe", ItemKind.WARDROBE, 1200, 600, 2100, _front(600)),
    _t("desk", "Desk", ItemKind.DESK, 1400, 700, 750, _front(700)),
    _t("desk-chair", "Desk chair", ItemKind.CHAIR, 600, 600, 1000),
    _t("sofa", "Two-seat sofa", ItemKind.SOFA, 1700, 900, 850, _front(400)),
    _t("dining-table", "Small table", ItemKind.TABLE, 1200, 800, 750),
    _t("bookcase", "Bookcase", ItemKind.STORAGE, 800, 300, 1800, _front(500)),
    _t("nightstand", "Nightstand", ItemKind.STORAGE, 450, 400, 500),
    _t("rug", "Rug", ItemKind.RUG, 1600, 2300, 10),
]
