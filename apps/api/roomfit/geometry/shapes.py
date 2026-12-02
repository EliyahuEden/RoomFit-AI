"""Shared geometric primitives used by the individual checks."""

import math
from collections.abc import Iterable, Iterator
from dataclasses import dataclass

from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry

from roomfit.geometry.footprint import Corner, cos_sin, footprint
from roomfit.geometry.models import (
    Door,
    Face,
    FurnitureItem,
    ItemKind,
    Obstacle,
    SceneDocument,
    WallEnd,
    Window,
)
from roomfit.geometry.report import RegionPoint

# Touching is allowed. Shared or protruding area must exceed this to count.
AREA_TOLERANCE_MM2 = 0.5
# Anything lower than this gets in the way of a standing adult.
PERSON_HEIGHT_MM = 1_800


@dataclass(frozen=True)
class Solid:
    """A furniture item or fixed obstacle as the checks see it."""

    id: str
    name: str
    source: FurnitureItem | Obstacle
    corners: list[Corner]
    shape: Polygon
    bottom: int
    top: int

    @property
    def fixed(self) -> bool:
        return isinstance(self.source, Obstacle)

    @property
    def is_rug(self) -> bool:
        return isinstance(self.source, FurnitureItem) and self.source.kind is ItemKind.RUG

    @property
    def is_chair(self) -> bool:
        return isinstance(self.source, FurnitureItem) and self.source.kind is ItemKind.CHAIR

    def occupies(self, bottom: float, top: float) -> bool:
        """Whether it shares height with the range. Meeting at a height is contact."""
        return self.bottom < top and bottom < self.top

    def blocks_person(self) -> bool:
        # Chairs are moved out of the way when someone walks past or uses furniture.
        return not self.is_rug and not self.is_chair and self.occupies(0, PERSON_HEIGHT_MM)


def make_solid(source: FurnitureItem | Obstacle) -> Solid:
    corners = footprint(source)
    return Solid(
        id=source.id,
        name=source.name,
        source=source,
        corners=corners,
        shape=Polygon(corners),
        bottom=source.elevation_mm,
        top=source.elevation_mm + source.height_mm,
    )


def room_polygon(scene: SceneDocument) -> Polygon:
    return Polygon([(v.x_mm, v.y_mm) for v in scene.room.vertices])


@dataclass(frozen=True)
class WallFrame:
    """A wall as seen from its NEAR end: `along` points to FAR, `inward` into the room."""

    start: Corner
    along: Corner
    inward: Corner
    length: float

    def point(self, distance: float, depth: float = 0) -> Corner:
        return (
            self.start[0] + self.along[0] * distance + self.inward[0] * depth,
            self.start[1] + self.along[1] * distance + self.inward[1] * depth,
        )

    def strip(self, start: float, end: float, depth: float) -> Polygon:
        """A rectangle against the wall, reaching `depth` into the room."""
        return Polygon(
            [self.point(start), self.point(end), self.point(end, depth), self.point(start, depth)]
        )


def wall_frame(scene: SceneDocument, index: int) -> WallFrame:
    vertices = [(v.x_mm, v.y_mm) for v in scene.room.vertices]
    a, b = vertices[index], vertices[(index + 1) % len(vertices)]
    near, far = sorted((a, b))
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    along = ((far[0] - near[0]) / length, (far[1] - near[1]) / length)
    twice_area = sum(
        p[0] * q[1] - q[0] * p[1]
        for p, q in zip(vertices, vertices[1:] + vertices[:1], strict=True)
    )
    sign = 1 if twice_area > 0 else -1
    inward = (-(b[1] - a[1]) * sign / length, (b[0] - a[0]) * sign / length)
    return WallFrame(start=near, along=along, inward=inward, length=length)


def opening_span(opening: Door | Window) -> tuple[int, int]:
    return opening.offset_mm, opening.offset_mm + opening.width_mm


def hinge_distance(door: Door) -> int:
    start, end = opening_span(door)
    return start if door.hinge is WallEnd.NEAR else end


def face_rectangle(
    item: FurnitureItem, face: Face, depth: float, widen: float = 0
) -> tuple[Polygon, Corner, Corner]:
    """The zone `depth` deep outside one face. Returns (zone, face centre, outward unit)."""
    half_w, half_d = item.width_mm / 2, item.depth_mm / 2
    normal: Corner = {
        Face.FRONT: (0.0, 1.0),
        Face.BACK: (0.0, -1.0),
        Face.LEFT: (-1.0, 0.0),
        Face.RIGHT: (1.0, 0.0),
    }[face]
    reach, half_span = (half_d, half_w) if normal[0] == 0 else (half_w, half_d)
    tangent = (normal[1], normal[0])
    half_span += widen

    def local(out: float, side: float) -> Corner:
        return (
            normal[0] * out + tangent[0] * side,
            normal[1] * out + tangent[1] * side,
        )

    cos, sin = cos_sin(item.rotation_deg)

    def to_plan(point: Corner) -> Corner:
        x, y = point
        return (item.x_mm + x * cos - y * sin, item.y_mm + x * sin + y * cos)

    zone = Polygon(
        [
            to_plan(local(out, side))
            for out, side in (
                (reach, -half_span),
                (reach, half_span),
                (reach + depth, half_span),
                (reach + depth, -half_span),
            )
        ]
    )
    centre = to_plan(local(reach, 0))
    outward = (normal[0] * cos - normal[1] * sin, normal[0] * sin + normal[1] * cos)
    return zone, centre, outward


def polygons(geometry: BaseGeometry) -> Iterator[Polygon]:
    """The polygonal parts of any result, ignoring stray points and lines."""
    if isinstance(geometry, Polygon):
        if geometry.area > 0:
            yield geometry
        return
    for part in getattr(geometry, "geoms", []):
        yield from polygons(part)


def ring(points: Iterable[tuple[float, float]]) -> list[RegionPoint]:
    return [RegionPoint(x_mm=round(x, 3), y_mm=round(y, 3)) for x, y in points]


def regions(geometry: BaseGeometry) -> list[list[RegionPoint]]:
    return [ring(list(part.exterior.coords)[:-1]) for part in polygons(geometry)]


def bounds_overlap(a: BaseGeometry, b: BaseGeometry) -> bool:
    ax0, ay0, ax1, ay1 = a.bounds
    bx0, by0, bx1, by1 = b.bounds
    return bool(ax0 < bx1 and bx0 < ax1 and ay0 < by1 and by0 < ay1)


def shares_area(a: BaseGeometry, b: BaseGeometry) -> bool:
    return bounds_overlap(a, b) and a.intersection(b).area > AREA_TOLERANCE_MM2


def whole_mm(value: float) -> int:
    return max(1, round(value))


def penetration_depth(a: list[Corner], b: list[Corner]) -> float:
    """Shortest straight move that separates two rectangles (separating axis theorem)."""
    best = math.inf
    for rect in (a, b):
        for i in (0, 1):  # the two edge directions of a rectangle
            (x0, y0), (x1, y1) = rect[i], rect[i + 1]
            length = math.hypot(x1 - x0, y1 - y0)
            nx, ny = -(y1 - y0) / length, (x1 - x0) / length
            pa = [x * nx + y * ny for x, y in a]
            pb = [x * nx + y * ny for x, y in b]
            best = min(best, max(pa) - min(pb), max(pb) - min(pa))
    return best
