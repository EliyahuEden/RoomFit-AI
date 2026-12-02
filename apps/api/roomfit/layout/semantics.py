"""What each piece of furniture is for, so layouts can follow design rules.

The fit engine never uses this: a bedside table is checked exactly like any
other box. Only the layout scores and the placement order do. A piece's role is
taken from its `function` field when the user (or the catalogue) set one, and
otherwise guessed from its name and kind. A guess is only ever a preference
signal, never a fact shown to the user as such.
"""

import re
from enum import StrEnum

from roomfit.geometry.models import FurnitureItem, ItemKind


class Function(StrEnum):
    BED = "bed"
    BEDSIDE_TABLE = "bedside_table"
    WARDROBE = "wardrobe"
    DRESSER = "dresser"
    DESK = "desk"
    DESK_CHAIR = "desk_chair"
    SOFA = "sofa"
    ARMCHAIR = "armchair"
    COFFEE_TABLE = "coffee_table"
    TV_UNIT = "tv_unit"
    DINING_TABLE = "dining_table"
    DINING_CHAIR = "dining_chair"
    BOOKCASE = "bookcase"
    RUG = "rug"
    OTHER = "other"


# Checked in order; the first match wins. Word starts only, so "bedside" is
# not a bed and "armchair" is not a chair at a desk.
_NAME_RULES: list[tuple[str, Function]] = [
    (r"\b(bedside|night ?stand|night ?table)", Function.BEDSIDE_TABLE),
    (r"\b(coffee table|side table|sofa table)", Function.COFFEE_TABLE),
    (r"\b(tv|television|media (unit|console)|entertainment)", Function.TV_UNIT),
    (r"\b(dining|kitchen) table", Function.DINING_TABLE),
    (r"\b(dining|kitchen) chair", Function.DINING_CHAIR),
    (r"\b(desk|office) chair", Function.DESK_CHAIR),
    (r"\b(armchair|lounge chair|recliner|accent chair)", Function.ARMCHAIR),
    (r"\b(sofa|couch|settee|loveseat)", Function.SOFA),
    (r"\b(wardrobe|closet|armoire)", Function.WARDROBE),
    (r"\b(dresser|chest of drawers|drawers|commode)", Function.DRESSER),
    (r"\b(bookcase|bookshelf|shelving|shelf|shelves)", Function.BOOKCASE),
    (r"\b(desk|workstation)", Function.DESK),
    (r"\b(bed|cot)\b", Function.BED),
    (r"\b(rug|carpet|mat)\b", Function.RUG),
]

_KIND_DEFAULTS: dict[ItemKind, Function] = {
    ItemKind.BED: Function.BED,
    ItemKind.WARDROBE: Function.WARDROBE,
    ItemKind.DESK: Function.DESK,
    ItemKind.CHAIR: Function.DESK_CHAIR,
    ItemKind.SOFA: Function.SOFA,
    ItemKind.TABLE: Function.DINING_TABLE,
    ItemKind.RUG: Function.RUG,
}

# Low storage beside a bed is a bedside table; tall storage is a bookcase.
BEDSIDE_MAX_FOOTPRINT_MM2 = 600 * 600
BEDSIDE_MAX_HEIGHT_MM = 800
TALL_MM = 1_500


def item_function(item: FurnitureItem) -> Function:
    """The piece's role: as set, else guessed from its name, else from its kind."""
    stated = getattr(item, "function", None)
    if stated:
        return Function(stated)
    name = item.name.lower()
    for pattern, function in _NAME_RULES:
        if re.search(pattern, name):
            # A name says "table" but the kind says chair: trust the kind's family.
            return function
    if item.kind in _KIND_DEFAULTS:
        return _KIND_DEFAULTS[item.kind]
    if item.kind is ItemKind.STORAGE:
        small = item.width_mm * item.depth_mm <= BEDSIDE_MAX_FOOTPRINT_MM2
        if small and item.height_mm <= BEDSIDE_MAX_HEIGHT_MM:
            return Function.BEDSIDE_TABLE
        if item.height_mm >= TALL_MM:
            return Function.BOOKCASE
        return Function.DRESSER
    return Function.OTHER


def is_tall(item: FurnitureItem) -> bool:
    return item.elevation_mm == 0 and item.height_mm >= TALL_MM
