"""Where an item could go: against a wall, on a coarse free grid, or at a desk."""

import math
from collections.abc import Iterator
from dataclasses import dataclass, field

from shapely.geometry import LineString, Polygon

from roomfit.geometry.footprint import cos_sin
from roomfit.geometry.models import Face, FurnitureItem, ItemKind, SceneDocument
from roomfit.geometry.shapes import Solid, face_rectangle, make_solid, wall_frame
from roomfit.layout.semantics import Function, item_function

# Distance between positions tried along a wall. Ends of walls and the edges of
# doors and windows are always tried as well.
WALL_STEP_MM = 100
# Spacing of the free grid used for tables and chairs.
GRID_STEP_MM = 200

# Which side of an item may stand against a wall. The front never does: it is
# where the item is used.
_WALL_FACES: tuple[tuple[str, tuple[int, int]], ...] = (
    ("back", (0, -1)),
    ("left", (-1, 0)),
    ("right", (1, 0)),
)
_FREE_KINDS = {ItemKind.TABLE, ItemKind.CHAIR}


@dataclass(eq=False)
class Placement:
    """One position for one item, with the geometry the search needs."""

    item: FurnitureItem  # the item, already moved here
    wall: int | None  # the wall it stands against; None on the free grid
    face: str  # "back", "left" or "right" against the wall; "free"; "desk"
    corner: bool  # flush with the end of its wall
    solid: Solid = field(init=False)
    # Per access requirement: (depth, [(face, zone)]).
    zones: list[tuple[int, list[tuple[Face, Polygon]]]] = field(init=False)

    def __post_init__(self) -> None:
        self.solid = make_solid(self.item)
        self.zones = [
            (
                requirement.depth_mm,
                [
                    (face, face_rectangle(self.item, face, requirement.depth_mm)[0])
                    for face in requirement.faces
                ],
            )
            for requirement in self.item.access
        ]

    @property
    def key(self) -> tuple[float, float, int]:
        return (self.item.x_mm, self.item.y_mm, self.item.rotation_deg)


def half_mm(value: float) -> float:
    return round(value * 2) / 2


def moved(item: FurnitureItem, x: float, y: float, rotation: int) -> FurnitureItem:
    return item.model_copy(
        update={"x_mm": half_mm(x), "y_mm": half_mm(y), "rotation_deg": rotation}
    )


def rotation_facing(normal: tuple[int, int], target: tuple[float, float]) -> int:
    """The whole-degree rotation that turns a local face normal closest to `target`."""
    turn = math.degrees(math.atan2(target[1], target[0]) - math.atan2(normal[1], normal[0]))
    return round(turn) % 360


def facing_error(rotation: int, normal: tuple[int, int], target: tuple[float, float]) -> float:
    """How far, in radians, a face turned by `rotation` misses `target`."""
    cos, sin = cos_sin(rotation)
    nx, ny = normal
    turned = (nx * cos - ny * sin, nx * sin + ny * cos)
    cross = turned[0] * target[1] - turned[1] * target[0]
    dot = turned[0] * target[0] + turned[1] * target[1]
    return abs(math.atan2(cross, dot))


def wall_placements(item: FurnitureItem, scene: SceneDocument) -> Iterator[Placement]:
    for wall in range(len(scene.room.vertices)):
        frame = wall_frame(scene, wall)
        outward = (-frame.inward[0], -frame.inward[1])
        slanted = abs(frame.along[0]) > 1e-9 and abs(frame.along[1]) > 1e-9
        edges = [
            edge
            for opening in scene.room.openings
            if opening.wall_index == wall
            for edge in (opening.offset_mm, opening.offset_mm + opening.width_mm)
        ]
        for face, normal in _WALL_FACES:
            rotation = rotation_facing(normal, outward)
            along, across = (
                (item.width_mm, item.depth_mm) if face == "back" else (item.depth_mm, item.width_mm)
            )
            span = frame.length - along
            if span < 0:
                continue
            if slanted:
                # Rotations are whole degrees and centres half millimetres, so
                # against a slanted wall the piece is a little off it. Step it in
                # just far enough that its back corners stay on the room side.
                tilt = facing_error(rotation, normal, outward)
                across += 2 * (math.ceil(math.sin(tilt) * along / 2) + 1)
            offsets = {0.0, span, *range(WALL_STEP_MM, int(span), WALL_STEP_MM)}
            # Right beside a door or window, on either side of it.
            offsets |= {o for e in edges for o in (e, e - along) if 0 <= o <= span}
            for offset in sorted(offsets):
                x, y = frame.point(offset + along / 2, across / 2)
                yield Placement(
                    item=moved(item, x, y, rotation),
                    wall=wall,
                    face=face,
                    corner=offset in (0, span),
                )


def free_placements(item: FurnitureItem, scene: SceneDocument) -> Iterator[Placement]:
    if item.kind not in _FREE_KINDS:
        return
    xs = [v.x_mm for v in scene.room.vertices]
    ys = [v.y_mm for v in scene.room.vertices]
    rotations = (0, 90, 180, 270) if item.kind is ItemKind.CHAIR else (0, 90)
    for x in range(min(xs) + GRID_STEP_MM, max(xs), GRID_STEP_MM):
        for y in range(min(ys) + GRID_STEP_MM, max(ys), GRID_STEP_MM):
            for rotation in rotations:
                yield Placement(
                    item=moved(item, x, y, rotation), wall=None, face="free", corner=False
                )


def desk_placements(chair: FurnitureItem, placed: list[Placement]) -> Iterator[Placement]:
    """A chair pulled up to the front of a desk or table that is already placed.

    A desk chair goes to a desk and a dining chair to a dining table; never to a
    coffee table or a TV unit.
    """
    seat = item_function(chair)
    wanted = {
        Function.DESK_CHAIR: {Function.DESK},
        Function.DINING_CHAIR: {Function.DINING_TABLE},
    }.get(seat, {Function.DESK, Function.DINING_TABLE})
    for host in placed:
        if host.item.kind not in (ItemKind.DESK, ItemKind.TABLE):
            continue
        if item_function(host.item) not in wanted:
            continue
        _, centre, outward = face_rectangle(host.item, Face.FRONT, 1)
        x = centre[0] + outward[0] * chair.depth_mm / 2
        y = centre[1] + outward[1] * chair.depth_mm / 2
        rotation = (host.item.rotation_deg + 180) % 360
        yield Placement(item=moved(chair, x, y, rotation), wall=None, face="desk", corner=False)


def candidate_placements(item: FurnitureItem, scene: SceneDocument) -> list[Placement]:
    seen: set[tuple[float, float, int]] = set()
    found = []
    for placement in (*wall_placements(item, scene), *free_placements(item, scene)):
        if placement.key not in seen:
            seen.add(placement.key)
            found.append(placement)
    return found


# How far a coffee table stands from the front of a sofa: the middle of the
# 35-50 cm that is comfortable to reach and still walk past.
COFFEE_TABLE_GAP_MM = 425
# A small gap so a bedside table never touches the bed's side.
BEDSIDE_GAP_MM = 20


def _at(host: FurnitureItem, local_x: float, local_y: float) -> tuple[float, float]:
    cos, sin = cos_sin(host.rotation_deg)
    return (host.x_mm + local_x * cos - local_y * sin, host.y_mm + local_x * sin + local_y * cos)


def companion_placements(
    item: FurnitureItem, hosts: list[FurnitureItem], room: Polygon | None = None
) -> Iterator[Placement]:
    """Positions that go with a piece already in the room: bedside tables at the
    head of a bed, a coffee table in front of a sofa, a TV on the wall the sofa
    faces, chairs around a table."""
    role = item_function(item)
    for host in hosts:
        kind = item_function(host)
        turn = host.rotation_deg
        spots: list[tuple[float, float, int]] = []
        if role is Function.BEDSIDE_TABLE and kind is Function.BED:
            across = host.width_mm / 2 + item.width_mm / 2 + BEDSIDE_GAP_MM
            down = -host.depth_mm / 2 + item.depth_mm / 2
            spots = [(-across, down, turn), (across, down, turn)]
        elif role is Function.COFFEE_TABLE and kind is Function.SOFA:
            spots = [(0, host.depth_mm / 2 + COFFEE_TABLE_GAP_MM + item.depth_mm / 2, turn)]
        elif role is Function.TV_UNIT and kind is Function.SOFA and room is not None:
            # Straight ahead of the sofa, back against the first wall it meets.
            reach = _distance_ahead(host, room)
            if reach is not None:
                spots = [(0, reach - item.depth_mm / 2 - 1, (turn + 180) % 360)]
        elif role is Function.DINING_CHAIR and kind is Function.DINING_TABLE:
            half_w, half_d = host.width_mm / 2, host.depth_mm / 2
            # Seats stand just clear of the table edge, facing it. (Tucked under,
            # the engine would count them as overlapping the table.)
            reach = item.depth_mm / 2 + 10
            for offset in (
                (-host.width_mm / 4, host.width_mm / 4) if host.width_mm >= 1200 else (0,)
            ):
                spots.append((offset, half_d + reach, (turn + 180) % 360))
                spots.append((offset, -half_d - reach, turn))
            # At the ends, turned to face the table across its width.
            spots.append((-half_w - reach, 0, (turn + 270) % 360))
            spots.append((half_w + reach, 0, (turn + 90) % 360))
        for local_x, local_y, rotation in spots:
            x, y = _at(host, local_x, local_y)
            yield Placement(
                item=moved(item, x, y, rotation), wall=None, face="companion", corner=False
            )


def _distance_ahead(item: FurnitureItem, room: Polygon) -> float | None:
    """How far ahead of the item's centre, straight out of its front, a wall is."""
    cos, sin = cos_sin(item.rotation_deg)
    front = (-sin, cos)
    far = 100_000
    ray = LineString(
        [(item.x_mm, item.y_mm), (item.x_mm + front[0] * far, item.y_mm + front[1] * far)]
    )
    hit = ray.intersection(room.exterior)
    if hit.is_empty:
        return None
    points = [hit] if hit.geom_type == "Point" else list(getattr(hit, "geoms", []))
    distances = [
        math.hypot(p.x - item.x_mm, p.y - item.y_mm) for p in points if p.geom_type == "Point"
    ]
    return min(distances) if distances else None
