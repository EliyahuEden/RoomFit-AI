"""Canonical scene model, schema version 3.

Lengths are millimetres and rotations integer degrees. Sizes are whole
millimetres; centre positions may be half millimetres, so that an odd-sized item
can sit exactly on an edge (0.5 is exact in binary floating point).

Plan coordinates: x points right, y points down. (x_mm, y_mm) is the centre of a
footprint and rotation is clockwise as seen from above.
"""

import math
import uuid
from enum import StrEnum
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from shapely.geometry import Polygon

SCHEMA_VERSION = 3
MAX_ITEMS = 200
MAX_OPENINGS = 20
MAX_OBSTACLES = 50
MAX_ACCESS_REQUIREMENTS = 6
MIN_ROOM_SIDE_MM = 300
# The shortest wall: short enough for the returns of a niche or a chimney breast.
MIN_WALL_MM = 100
MAX_ROOM_CORNERS = 64
# Corners that turn by less than this are a straight wall drawn with a kink.
MIN_TURN_DEG = 1
MAX_COORD_MM = 100_000
MAX_RUG_HEIGHT_MM = 50


class _Model(BaseModel):
    # defaults_required: fields with defaults are still always present in responses.
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)


def _int(low: int, high: int) -> object:
    # strict: reject "1200" and 1200.5 instead of silently coercing measurements.
    return Field(strict=True, ge=low, le=high)


RoomCoord = Annotated[int, _int(0, MAX_COORD_MM)]
Position = Annotated[
    float, Field(strict=True, ge=-MAX_COORD_MM, le=2 * MAX_COORD_MM, multiple_of=0.5)
]
FootprintLength = Annotated[int, _int(10, 20_000)]
HeightLength = Annotated[int, _int(10, 10_000)]
Elevation = Annotated[int, _int(0, 10_000)]
CeilingHeight = Annotated[int, _int(1_500, 10_000)]
Rotation = Annotated[int, _int(0, 359)]
ItemId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
WallIndex = Annotated[int, _int(0, MAX_ROOM_CORNERS - 1)]
WallOffset = Annotated[int, _int(0, MAX_COORD_MM)]
OpeningWidth = Annotated[int, _int(100, 10_000)]
CatalogId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
HexColour = Annotated[str, StringConstraints(pattern=r"^#[0-9a-f]{6}$")]


class ItemKind(StrEnum):
    BED = "bed"
    WARDROBE = "wardrobe"
    DESK = "desk"
    CHAIR = "chair"
    SOFA = "sofa"
    TABLE = "table"
    STORAGE = "storage"
    RUG = "rug"
    OTHER = "other"


class ObstacleKind(StrEnum):
    RADIATOR = "radiator"
    COLUMN = "column"
    BUILT_IN = "built_in"
    OTHER = "other"


class DimensionSource(StrEnum):
    UNCONFIRMED = "unconfirmed"
    USER_CONFIRMED = "user_confirmed"


class DisplayUnit(StrEnum):
    MM = "mm"
    CM = "cm"
    M = "m"


class Face(StrEnum):
    """Sides of an item at rotation 0: front faces down the plan (+y), left is -x."""

    FRONT = "front"
    BACK = "back"
    LEFT = "left"
    RIGHT = "right"


class DoorType(StrEnum):
    HINGED = "hinged"
    SLIDING = "sliding"
    OPEN = "open"  # a doorway with no leaf in the room, including pocket doors


class WallEnd(StrEnum):
    """An end of a wall: NEAR has the smaller x (or y), FAR the larger."""

    NEAR = "near"
    FAR = "far"


class SwingDirection(StrEnum):
    INWARD = "inward"
    OUTWARD = "outward"


class Point(_Model):
    x_mm: RoomCoord
    y_mm: RoomCoord


class Door(_Model):
    kind: Literal["door"]
    id: ItemId
    name: Name
    wall_index: WallIndex
    # From the wall's NEAR end to the start of the opening.
    offset_mm: WallOffset
    width_mm: OpeningWidth
    height_mm: HeightLength
    door_type: DoorType
    # Hinged: where the hinge is. Sliding: the direction the leaf slides to.
    hinge: WallEnd
    swing: SwingDirection
    open_angle_deg: Annotated[int, _int(45, 180)]
    # Sliding only: how far the track and leaf stick out into the room.
    track_depth_mm: Annotated[int, _int(0, 300)]


class Window(_Model):
    kind: Literal["window"]
    id: ItemId
    name: Name
    wall_index: WallIndex
    offset_mm: WallOffset
    width_mm: OpeningWidth
    height_mm: HeightLength
    sill_height_mm: Elevation


Opening = Annotated[Door | Window, Field(discriminator="kind")]


# How the room's shape was obtained. Only the user can mark a room measured.
GeometryStatus = Literal["estimated", "calibrated", "measured"]
TileLength = Annotated[int, _int(50, 10_000)]


class SurfaceLook(_Model):
    """How walls or the floor look. The engine never reads it.

    A texture is a straightened patch of one of the room's photos, repeated at
    its real size. Viewers who can't load it see `color`, its average colour.
    """

    color: HexColour | None = None
    texture_id: uuid.UUID | None = None
    tile_width_mm: TileLength | None = None
    tile_height_mm: TileLength | None = None

    @model_validator(mode="after")
    def _texture_has_size(self) -> Self:
        sized = self.tile_width_mm is not None and self.tile_height_mm is not None
        if self.texture_id is not None and not sized:
            raise ValueError("A surface texture needs its real width and height.")
        if self.texture_id is None and (self.tile_width_mm or self.tile_height_mm):
            raise ValueError("A tile size belongs to a surface texture.")
        return self


class RoomLook(_Model):
    walls: SurfaceLook | None = None
    floor: SurfaceLook | None = None


class Room(_Model):
    vertices: list[Point] = Field(min_length=3, max_length=MAX_ROOM_CORNERS)
    ceiling_height_mm: CeilingHeight
    openings: list[Opening] = Field(max_length=MAX_OPENINGS)
    # The user's statement that every door, window and fixed obstacle is entered.
    # An empty list alone does not show that there is nothing there.
    features_confirmed: bool
    # True while the walls and ceiling are guesses (a room started from photos).
    # The engine checks the layout but never calls it a fit until it is measured.
    size_estimated: bool = False
    # Finer than size_estimated: estimated, calibrated from one measured wall, or
    # measured. Optional, so older rooms keep working; when given, both agree.
    geometry_status: GeometryStatus | None = None
    look: RoomLook | None = None

    @model_validator(mode="after")
    def _check_shape_and_openings(self) -> Self:
        if self.geometry_status is not None and self.size_estimated != (
            self.geometry_status != "measured"
        ):
            raise ValueError("A measured room is not estimated, and an unmeasured one is.")
        outline = [(v.x_mm, v.y_mm) for v in self.vertices]
        problem = room_shape_problem(outline) or openings_problem(
            outline, self.ceiling_height_mm, self.openings
        )
        if problem:
            raise ValueError(problem)
        return self


def wall_length(a: tuple[int, int], b: tuple[int, int]) -> float:
    return math.hypot(b[0] - a[0], b[1] - a[1])


def room_shape_problem(pts: list[tuple[int, int]]) -> str | None:
    """Return why the outline is not a usable room, else None.

    Any simple polygon works: walls at any angle, niches, alcoves and angled
    corners. Schema-3 rectangles and L-shapes are special cases of it.
    """
    n = len(pts)
    if not 3 <= n <= MAX_ROOM_CORNERS:
        return f"A room needs between 3 and {MAX_ROOM_CORNERS} corners."
    for i in range(n):
        if wall_length(pts[i], pts[(i + 1) % n]) < MIN_WALL_MM:
            return f"Every wall must be at least {MIN_WALL_MM} mm long."
    min_sin = math.sin(math.radians(MIN_TURN_DEG))
    for i in range(n):
        (ax, ay), (bx, by), (cx, cy) = pts[i - 1], pts[i], pts[(i + 1) % n]
        ux, uy, vx, vy = bx - ax, by - ay, cx - bx, cy - by
        cross = ux * vy - uy * vx
        if ux * vx + uy * vy > 0 and abs(cross) < min_sin * math.hypot(ux, uy) * math.hypot(vx, vy):
            return "Walls must turn at every corner."
    polygon = Polygon(pts)
    if not polygon.is_valid:
        return "Walls must not cross or touch each other."
    # The narrowest way across, whatever direction the room faces.
    box = polygon.minimum_rotated_rectangle
    corners = list(box.exterior.coords)
    across = min(wall_length(corners[0], corners[1]), wall_length(corners[1], corners[2]))
    if across < MIN_ROOM_SIDE_MM:
        return f"The room must be at least {MIN_ROOM_SIDE_MM} mm across."
    return None


def openings_problem(
    pts: list[tuple[int, int]], ceiling_mm: int, openings: list[Door | Window]
) -> str | None:
    taken: dict[int, list[tuple[int, int, str]]] = {}
    for opening in openings:
        if opening.wall_index >= len(pts):
            return f"{opening.name} is on a wall that does not exist."
        (ax, ay), (bx, by) = pts[opening.wall_index], pts[(opening.wall_index + 1) % len(pts)]
        length = wall_length((ax, ay), (bx, by))
        start, end = opening.offset_mm, opening.offset_mm + opening.width_mm
        if end > length + 1e-6:
            return f"{opening.name} does not fit on its {math.floor(length)} mm wall."
        sill = opening.sill_height_mm if isinstance(opening, Window) else 0
        if sill + opening.height_mm > ceiling_mm:
            return f"{opening.name} reaches above the ceiling."
        for other_start, other_end, other_name in taken.get(opening.wall_index, []):
            if start < other_end and other_start < end:
                return f"{opening.name} overlaps {other_name} on the same wall."
        taken.setdefault(opening.wall_index, []).append((start, end, opening.name))
        if (
            isinstance(opening, Door)
            and opening.door_type is DoorType.SLIDING
            and opening.track_depth_mm > 0
        ):
            room_to_slide = start if opening.hinge is WallEnd.NEAR else length - end
            if room_to_slide < opening.width_mm:
                return f"{opening.name} has no wall to slide along on that side."
    return None


class AccessRequirement(_Model):
    """Free space the user wants beside an item. Any ONE listed face satisfies it."""

    faces: list[Face] = Field(min_length=1, max_length=4)
    depth_mm: Annotated[int, _int(50, 3_000)]

    @model_validator(mode="after")
    def _unique_faces(self) -> Self:
        if len(self.faces) != len(set(self.faces)):
            raise ValueError("An access requirement lists each side once.")
        return self


class BuiltParams(_Model):
    """A model built from the user's choices: a box carcass with drawers, doors
    or open shelves in a grid, standing on legs, a plinth or nothing."""

    fronts: Literal["drawers", "doors", "open"]
    columns: Annotated[int, Field(strict=True, ge=1, le=4)]
    rows: Annotated[int, Field(strict=True, ge=1, le=6)]
    base: Literal["legs", "plinth", "none"]
    handle: Literal["bar", "knob", "none"]
    body_color: HexColour
    front_color: HexColour | None = None
    # Legs, plinth and handles.
    accent_color: HexColour | None = None

    @model_validator(mode="after")
    def _open_has_no_handles(self) -> Self:
        if self.fronts == "open" and self.handle != "none":
            raise ValueError("Open shelves have no handles.")
        return self


class ModelLook(_Model):
    """A 3D look from the user's furniture library, drawn stretched to the item's
    own width, depth and height. Looks only: the engine never reads it."""

    asset_id: uuid.UUID
    kind: Literal["glb", "built"]
    # Quarter turns that bring the model's front to face the item's front.
    front_deg: Literal[0, 90, 180, 270]
    params: BuiltParams | None = None

    @model_validator(mode="after")
    def _params_for_built_only(self) -> Self:
        if (self.kind == "built") != (self.params is not None):
            raise ValueError("A built model has its choices; an uploaded one has none.")
        return self


class Appearance(_Model):
    """How an item looks: a catalog family's model, in one of its finishes.

    Only the 2D and 3D views read it; the engine never does. Ids that the
    catalog no longer has are kept and drawn as a plain box.
    """

    family_id: CatalogId
    finish_id: CatalogId
    # A colour taken from the user's photo of the piece, drawn instead of the
    # finish's own colour. The finish still sets the material (wood, fabric...).
    color: HexColour | None = None
    # A second colour for the structural parts: legs, plinths, frames, backs.
    accent_color: HexColour | None = None
    # A model from the furniture library. Viewers who can't load it see the
    # family's own model instead.
    model: ModelLook | None = None


# Whole amounts in the smallest unit (cents), so sums are exact.
PriceCents = Annotated[int, Field(strict=True, ge=0, le=100_000_000)]


class Shopping(_Model):
    """Whether a piece is still to be bought, and its price. The engine never reads it."""

    to_buy: Annotated[bool, Field(strict=True)]
    price_cents: PriceCents | None = None


class FurnitureItem(_Model):
    id: ItemId
    name: Name
    kind: ItemKind
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    elevation_mm: Elevation
    x_mm: Position
    y_mm: Position
    rotation_deg: Rotation
    dimension_source: DimensionSource
    access: list[AccessRequirement] = Field(max_length=MAX_ACCESS_REQUIREMENTS)
    # The user's instruction that suggested changes must leave this item alone.
    # The user can still edit it directly. The engine ignores it.
    locked: Annotated[bool, Field(strict=True)]
    # Optional, added within schema 3: documents without it are unchanged.
    appearance: Appearance | None = None
    shopping: Shopping | None = None

    @model_validator(mode="after")
    def _rugs_are_flat(self) -> Self:
        # Rugs are exempt from collisions, so the exemption must not be usable
        # for anything with real height.
        if self.kind is ItemKind.RUG and (
            self.height_mm > MAX_RUG_HEIGHT_MM or self.elevation_mm != 0
        ):
            raise ValueError(
                f"A rug lies on the floor and is at most {MAX_RUG_HEIGHT_MM} mm thick."
            )
        return self


class Obstacle(_Model):
    """Something fixed that cannot be moved: radiator, column, built-in unit."""

    id: ItemId
    name: Name
    kind: ObstacleKind
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    elevation_mm: Elevation
    x_mm: Position
    y_mm: Position
    rotation_deg: Rotation


class Rules(_Model):
    """The user's own planning preferences. Not building or safety regulations."""

    # null turns the walking-route check off.
    walkway_width_mm: Annotated[int, _int(300, 1_500)] | None
    # Less spare room than this raises a tight-fit warning; 0 turns it off.
    fit_margin_mm: Annotated[int, _int(0, 100)]
    # Items this close to a window and taller than its sill are mentioned.
    window_clearance_mm: Annotated[int, _int(0, 500)]


class Budget(_Model):
    """What the room's shopping list may cost. The engine never reads it."""

    # ISO 4217, e.g. EUR, USD, GBP, ILS.
    currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
    amount_cents: PriceCents | None = None


class SceneDocument(_Model):
    schema_version: Literal[3]
    display_unit: DisplayUnit
    room: Room
    items: list[FurnitureItem] = Field(max_length=MAX_ITEMS)
    obstacles: list[Obstacle] = Field(max_length=MAX_OBSTACLES)
    rules: Rules
    budget: Budget | None = None

    @model_validator(mode="after")
    def _unique_ids(self) -> Self:
        ids = [x.id for x in (*self.items, *self.obstacles, *self.room.openings)]
        if len(ids) != len(set(ids)):
            raise ValueError("Ids must be unique within a scene.")
        return self
