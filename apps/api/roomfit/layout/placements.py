"""Where an item could go: against a wall, on a coarse free grid, or at a desk."""

from collections.abc import Iterator
from dataclasses import dataclass, field

from shapely.geometry import Polygon

from roomfit.geometry.footprint import cos_sin
from roomfit.geometry.models import Face, FurnitureItem, ItemKind, SceneDocument
from roomfit.geometry.shapes import Solid, face_rectangle, make_solid, wall_frame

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
    """The right-angle rotation that turns a local face normal to `target`."""
    for rotation in (0, 90, 180, 270):
        cos, sin = cos_sin(rotation)
        nx, ny = normal
        if (
            abs(nx * cos - ny * sin - target[0]) < 1e-9
            and abs(nx * sin + ny * cos - target[1]) < 1e-9
        ):
            return rotation
    raise ValueError("walls are axis-aligned, so a right-angle rotation always exists")


def wall_placements(item: FurnitureItem, scene: SceneDocument) -> Iterator[Placement]:
    for wall in range(len(scene.room.vertices)):
        frame = wall_frame(scene, wall)
        outward = (-frame.inward[0], -frame.inward[1])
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
    """A chair pulled up to the front of a desk or table that is already placed."""
    for host in placed:
        if host.item.kind not in (ItemKind.DESK, ItemKind.TABLE):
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
