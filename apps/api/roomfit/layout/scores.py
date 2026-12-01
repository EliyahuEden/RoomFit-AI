"""Measured qualities of a layout. Each is reported on its own, never blended.

All are measurements of the geometry, not judgements of taste.
"""

import math

from pydantic import BaseModel, ConfigDict
from shapely.geometry import box
from shapely.ops import unary_union
from shapely.prepared import prep

from roomfit.geometry.checks.access import check_face
from roomfit.geometry.models import FurnitureItem, ItemKind, Obstacle, SceneDocument, Window
from roomfit.geometry.shapes import PERSON_HEIGHT_MM, make_solid, room_polygon, wall_frame

# The open floor is measured on this grid, so it is a lower bound accurate to
# one cell.
OPEN_FLOOR_CELL_MM = 100
# Spare access space is measured up to this much beyond what was asked for.
SPARE_ACCESS_LIMIT_MM = 1_000


class LayoutScores(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    # The largest clear rectangle of floor, aligned with the walls.
    open_floor_width_mm: int
    open_floor_depth_mm: int
    open_floor_area_mm2: int
    # The least extra space, beyond the access space asked for, at any item.
    # Capped at SPARE_ACCESS_LIMIT_MM. None when no item asks for access space.
    least_spare_access_mm: int | None
    # From the centre of the nearest desk to the middle of the nearest window.
    # None without both a desk and a window.
    desk_to_window_mm: int | None


def _sources(scene: SceneDocument) -> list[FurnitureItem | Obstacle]:
    return [*scene.items, *scene.obstacles]


def _largest_rectangle(free: list[list[bool]]) -> tuple[int, int]:
    """Columns and rows of the largest all-True rectangle (histogram method)."""
    best = (0, 0)
    if not free:
        return best
    heights = [0] * len(free[0])
    for row in free:
        heights = [h + 1 if cell else 0 for h, cell in zip(heights, row, strict=True)]
        stack: list[int] = []  # column indices with rising heights
        for i in range(len(heights) + 1):
            height = heights[i] if i < len(heights) else 0
            while stack and heights[stack[-1]] >= height:
                top = heights[stack.pop()]
                left = stack[-1] + 1 if stack else 0
                if (i - left) * top > best[0] * best[1]:
                    best = (i - left, top)
            stack.append(i)
    return best


def open_floor(scene: SceneDocument) -> tuple[int, int]:
    """Width and depth, in mm, of the largest clear wall-aligned rectangle."""
    room = room_polygon(scene)
    shapes = [
        solid.shape
        for solid in map(make_solid, _sources(scene))
        if not solid.is_rug and solid.occupies(0, PERSON_HEIGHT_MM)
    ]
    blocked = prep(unary_union(shapes)) if shapes else None
    inside = prep(room)
    x0, y0, x1, y1 = (int(v) for v in room.bounds)
    cell = OPEN_FLOOR_CELL_MM
    free = []
    for y in range(y0, y1 - cell + 1, cell):
        row = []
        for x in range(x0, x1 - cell + 1, cell):
            # Shrunk by 1 mm so that furniture touching a cell edge does not count.
            square = box(x + 1, y + 1, x + cell - 1, y + cell - 1)
            row.append(
                inside.contains(square) and (blocked is None or not blocked.intersects(square))
            )
        free.append(row)
    columns, rows = _largest_rectangle(free)
    return columns * cell, rows * cell


def least_spare_access(scene: SceneDocument) -> int | None:
    room = room_polygon(scene)
    solids = [make_solid(s) for s in _sources(scene)]
    spare: list[int] = []
    for item in scene.items:
        for requirement in item.access:
            reach = requirement.depth_mm + SPARE_ACCESS_LIMIT_MM
            best = max(
                check_face(item, face, reach, solids, room).free_mm for face in requirement.faces
            )
            spare.append(best - requirement.depth_mm)
    return min(spare) if spare else None


def desk_to_window(scene: SceneDocument) -> int | None:
    windows = []
    for opening in scene.room.openings:
        if isinstance(opening, Window):
            frame = wall_frame(scene, opening.wall_index)
            windows.append(frame.point(opening.offset_mm + opening.width_mm / 2))
    desks = [(i.x_mm, i.y_mm) for i in scene.items if i.kind is ItemKind.DESK]
    if not windows or not desks:
        return None
    return round(min(math.dist(d, w) for d in desks for w in windows))


def score(scene: SceneDocument) -> LayoutScores:
    width, depth = open_floor(scene)
    return LayoutScores(
        open_floor_width_mm=width,
        open_floor_depth_mm=depth,
        open_floor_area_mm2=width * depth,
        least_spare_access_mm=least_spare_access(scene),
        desk_to_window_mm=desk_to_window(scene),
    )
