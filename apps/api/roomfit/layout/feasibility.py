"""Proofs that no arrangement can work. Only necessary conditions are used.

A search over a finite set of positions cannot prove that nothing fits, so
"impossible" is only ever said for one of these reasons:

1. Things that cannot move (obstacles, locked furniture, rugs) already break a
   rule. Every check is monotonic: adding furniture never removes an error.
2. An item is taller than the ceiling allows, wherever it stands.
3. An item cannot fit inside the room's bounding box at any angle: its shorter
   side is longer than the box's shorter side (a rectangle is at least as wide
   as its shorter side in every direction), or its diagonal is longer than the
   box's.
4. Floor-level furniture needs more floor than is left. Everything standing on
   the floor shares height, so none of it may overlap.
"""

import math

from shapely.ops import unary_union

from roomfit.geometry import validate_scene
from roomfit.geometry.models import FurnitureItem, ItemKind, Obstacle, SceneDocument
from roomfit.geometry.report import Severity
from roomfit.geometry.shapes import make_solid, room_polygon


def _mm2_to_m2(area: float) -> str:
    return f"{area / 1_000_000:.2f} m²"


def impossibility_reasons(scene: SceneDocument, movable: list[FurnitureItem]) -> list[str]:
    reasons: list[str] = []
    moving = {item.id for item in movable}
    fixed_items = [item for item in scene.items if item.id not in moving]

    fixed_scene = scene.model_copy(update={"items": fixed_items})
    for issue in validate_scene(fixed_scene).issues:
        if issue.severity is Severity.ERROR:
            reasons.append(f"Already, without the furniture being arranged: {issue.message}")

    ceiling = scene.room.ceiling_height_mm
    for item in movable:
        if item.elevation_mm + item.height_mm > ceiling:
            reasons.append(f"{item.name} is taller than the ceiling allows, wherever it stands.")

    xs = [v.x_mm for v in scene.room.vertices]
    ys = [v.y_mm for v in scene.room.vertices]
    box_w, box_d = max(xs) - min(xs), max(ys) - min(ys)
    for item in movable:
        short = min(item.width_mm, item.depth_mm)
        if short > min(box_w, box_d) or math.hypot(item.width_mm, item.depth_mm) > math.hypot(
            box_w, box_d
        ):
            reasons.append(f"{item.name} does not fit in this room at any angle.")

    room = room_polygon(scene)
    fixed_sources: list[FurnitureItem | Obstacle] = [*fixed_items, *scene.obstacles]
    floor_fixed = [
        make_solid(source).shape
        for source in fixed_sources
        if source.elevation_mm == 0
        and not (isinstance(source, FurnitureItem) and source.kind is ItemKind.RUG)
    ]
    taken = unary_union(floor_fixed).intersection(room).area if floor_fixed else 0.0
    needed = sum(
        item.width_mm * item.depth_mm
        for item in movable
        if item.elevation_mm == 0 and item.kind is not ItemKind.RUG
    )
    free = room.area - taken
    if needed > free:
        reasons.append(
            f"The furniture standing on the floor needs {_mm2_to_m2(needed)}, "
            f"but only {_mm2_to_m2(free)} of floor is free."
        )
    return reasons
