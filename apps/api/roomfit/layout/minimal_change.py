"""Place one new piece of furniture while moving as little as possible.

Asked to put, say, a wardrobe in front of the bed, the search tries in order:

1. a spot where nothing else moves;
2. a spot where one piece in the way moves;
3. a spot where two pieces in the way move;
4. a whole new arrangement with the piece in it, marked as disruptive.

Locked pieces, rugs and obstacles never move. Every answer is checked by the
fit engine: a plan is returned only if it adds no conflict the room did not
already have. When nothing works the answer is no, with what was measured.
"""

import math
import time
from collections.abc import Iterator
from enum import StrEnum

from pydantic import BaseModel, ConfigDict
from shapely.geometry import LineString, Polygon

from roomfit.geometry import validate_scene
from roomfit.geometry.checks.access import check_face
from roomfit.geometry.footprint import footprint
from roomfit.geometry.models import (
    AccessRequirement,
    Face,
    FurnitureItem,
    ItemKind,
    Obstacle,
    SceneDocument,
)
from roomfit.geometry.report import Severity, ValidationReport
from roomfit.geometry.shapes import (
    AREA_TOLERANCE_MM2,
    Solid,
    face_rectangle,
    make_solid,
    room_polygon,
    shares_area,
    wall_frame,
)
from roomfit.layout.design_rules import movement_cost
from roomfit.layout.generator import generate_layouts
from roomfit.layout.placements import (
    Placement,
    _distance_ahead,
    candidate_placements,
    moved,
    wall_placements,
)
from roomfit.layout.semantics import is_tall

# Engine calls are the expensive part; a search makes at most this many.
MAX_ENGINE_CALLS = 400
TIME_LIMIT_S = 6.0
# Positions tried per piece that has to make way.
MOVES_TRIED = 24
# Typical room to use a piece, when the request gives none. Shown to the user.
TYPICAL_ACCESS_MM: dict[ItemKind, tuple[list[Face], int]] = {
    ItemKind.WARDROBE: ([Face.FRONT], 600),
    ItemKind.DESK: ([Face.FRONT], 700),
    ItemKind.STORAGE: ([Face.FRONT], 500),
    ItemKind.BED: ([Face.LEFT, Face.RIGHT, Face.FRONT], 500),
    ItemKind.SOFA: ([Face.FRONT], 400),
}


class Relation(StrEnum):
    IN_FRONT_OF = "in_front_of"
    BESIDE = "beside"
    OPPOSITE = "opposite"
    AGAINST_WALL = "against_wall"
    ANYWHERE = "anywhere"


class Tier(StrEnum):
    NO_MOVES = "no_moves"
    ONE_MOVE = "one_move"
    TWO_MOVES = "two_moves"
    REARRANGED = "rearranged"


class PlacementPlan(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    found: bool
    tier: Tier | None
    # A full rearrangement: the person must confirm it knowingly.
    disruptive: bool
    scene: SceneDocument | None
    report: ValidationReport | None
    # Existing pieces that move, by id. The new piece is not counted.
    moved_ids: list[str]
    # Why nothing works, measured, when found is False.
    reason: str | None
    # Other places it would fit with nothing moved, in plain words.
    alternatives: list[str]
    engine_calls: int


def with_typical_access(item: FurnitureItem) -> FurnitureItem:
    """A new piece with no stated room to use it gets the typical amount."""
    if item.access or item.kind not in TYPICAL_ACCESS_MM:
        return item
    faces, depth = TYPICAL_ACCESS_MM[item.kind]
    return item.model_copy(update={"access": [AccessRequirement(faces=faces, depth_mm=depth)]})


def _errors(report: ValidationReport) -> set[tuple[str, tuple[str, ...]]]:
    return {
        (issue.code.value, tuple(sorted(issue.item_ids)))
        for issue in report.issues
        if issue.severity is Severity.ERROR
    }


class _Search:
    def __init__(self, scene: SceneDocument, new: FurnitureItem, anchor: str | None = None) -> None:
        self.base = scene
        self.new = new
        self.room = room_polygon(scene)
        self.base_errors = _errors(validate_scene(scene))
        self.calls = 0
        self.deadline = time.monotonic() + TIME_LIMIT_S
        # The piece the request is relative to ("in front of the bed") stays put.
        self.movable = {
            i.id: i
            for i in scene.items
            if not i.locked and i.kind is not ItemKind.RUG and i.id != anchor
        }

    def out_of_budget(self) -> bool:
        return self.calls >= MAX_ENGINE_CALLS or time.monotonic() > self.deadline

    def accept(self, items: list[FurnitureItem]) -> tuple[SceneDocument, ValidationReport] | None:
        """Engine-check a candidate: no conflict the room did not already have."""
        self.calls += 1
        scene = self.base.model_copy(update={"items": items})
        report = validate_scene(scene)
        if _errors(report) <= self.base_errors and not any(
            self.new.id in key[1] for key in _errors(report)
        ):
            return scene, report
        return None

    def blockers(
        self, spot: FurnitureItem, others: list[FurnitureItem]
    ) -> list[FurnitureItem] | None:
        """Pieces in the way of the new piece at `spot`, or None if a fixed thing is."""
        solid = make_solid(spot)
        if solid.shape.difference(self.room).area > AREA_TOLERANCE_MM2:
            return None
        zones = [
            face_rectangle(spot, face, req.depth_mm)[0] for req in spot.access for face in req.faces
        ]
        in_way: list[FurnitureItem] = []
        everything: list[FurnitureItem | Obstacle] = [*others, *self.base.obstacles]
        for other in everything:
            other_solid = make_solid(other)
            touches = (
                solid.occupies(other_solid.bottom, other_solid.top)
                and shares_area(solid.shape, other_solid.shape)
            ) or (
                other_solid.blocks_person()
                and len(zones) > 0
                and all(shares_area(zone, other_solid.shape) for zone in zones)
            )
            if not touches:
                continue
            if isinstance(other, Obstacle) or other.id not in self.movable:
                return None
            in_way.append(other)
        return in_way

    def moves_for(
        self, piece: FurnitureItem, fixed: list[FurnitureItem]
    ) -> Iterator[FurnitureItem]:
        """Where a piece in the way could go instead, nearest first."""
        things: list[FurnitureItem | Obstacle] = [*fixed, *self.base.obstacles]
        solids: list[Solid] = [make_solid(s) for s in things]
        options = sorted(
            candidate_placements(piece, self.base),
            key=lambda p: (
                math.dist((p.item.x_mm, p.item.y_mm), (piece.x_mm, piece.y_mm))
                + (0 if p.item.rotation_deg == piece.rotation_deg else 400)
            ),
        )
        tried = 0
        for option in options:
            if tried >= MOVES_TRIED:
                return
            shape = option.solid.shape
            if shape.difference(self.room).area > AREA_TOLERANCE_MM2:
                continue
            if any(
                s.occupies(option.solid.bottom, option.solid.top) and shares_area(shape, s.shape)
                for s in solids
            ):
                continue
            tried += 1
            yield option.item


def _spots(
    scene: SceneDocument,
    new: FurnitureItem,
    relation: Relation,
    target: FurnitureItem | None,
    wall: int | None,
) -> list[FurnitureItem]:
    """Positions for the new piece that satisfy the relation, best first."""
    room = room_polygon(scene)
    spots: list[tuple[float, FurnitureItem]] = []

    def add(x: float, y: float, rotation: int, rank: float) -> None:
        spots.append((rank, moved(new, x, y, rotation % 360)))

    if relation in (Relation.IN_FRONT_OF, Relation.OPPOSITE) and target is not None:
        cos, sin = (
            math.cos(math.radians(target.rotation_deg)),
            math.sin(math.radians(target.rotation_deg)),
        )
        front = (-sin, cos)
        side = (cos, sin)
        ahead = _distance_ahead(target, room) or 0
        for facing in (target.rotation_deg + 180, target.rotation_deg):
            half = new.depth_mm / 2
            distances = range(0, int(ahead) + 1, 50)
            for d in distances:
                centre = target.depth_mm / 2 + d + half
                if centre + half > ahead + 1:
                    break
                for shift in (0, -300, 300, -600, 600):
                    x = target.x_mm + front[0] * centre + side[0] * shift
                    y = target.y_mm + front[1] * centre + side[1] * shift
                    # In front: near the target. Opposite: against the far wall.
                    rank = d if relation is Relation.IN_FRONT_OF else ahead - centre - half
                    # Facing the target reads as one group; tall pieces stand
                    # with their back to a wall (the tall_storage_wall rule).
                    away = facing % 360 == target.rotation_deg % 360
                    spot = moved(new, x, y, facing % 360)
                    floating = is_tall(new) and _back_gap(spot, room) > 30
                    rank += abs(shift) * 0.5 + (1000 if away else 0) + (2000 if floating else 0)
                    add(x, y, facing, rank)
    if relation is Relation.BESIDE and target is not None:
        cos, sin = (
            math.cos(math.radians(target.rotation_deg)),
            math.sin(math.radians(target.rotation_deg)),
        )
        side = (cos, sin)
        front = (-sin, cos)
        for sign in (-1, 1):
            for gap in (20, 100, 200, 300, 500):
                across = target.width_mm / 2 + new.width_mm / 2 + gap
                back = -target.depth_mm / 2 + new.depth_mm / 2
                x = target.x_mm + side[0] * sign * across + front[0] * back
                y = target.y_mm + side[1] * sign * across + front[1] * back
                add(x, y, target.rotation_deg, gap)
    if relation is Relation.AGAINST_WALL and wall is not None:
        for p in wall_placements(new, scene):
            if p.wall == wall:
                add(p.item.x_mm, p.item.y_mm, p.item.rotation_deg, 0 if p.face == "back" else 200)
    if relation is Relation.ANYWHERE or not spots:
        for p in candidate_placements(new, scene):
            add(p.item.x_mm, p.item.y_mm, p.item.rotation_deg, 1000 if p.face != "back" else 900)
    spots.sort(key=lambda s: s[0])
    seen: set[tuple[float, float, int]] = set()
    ordered = []
    for _, spot in spots:
        key = (spot.x_mm, spot.y_mm, spot.rotation_deg)
        if key not in seen:
            seen.add(key)
            ordered.append(spot)
    return ordered


def _back_gap(item: FurnitureItem, room: Polygon) -> float:
    corners = footprint(item)
    return float(LineString([corners[0], corners[1]]).distance(room.exterior))


def _why_not(
    scene: SceneDocument, new: FurnitureItem, relation: Relation, target: FurnitureItem | None
) -> str:
    """A measured reason it doesn't fit, as specific as the request allows."""
    needs = sum(r.depth_mm for r in new.access if Face.FRONT in r.faces)
    if relation is Relation.IN_FRONT_OF and target is not None:
        room = room_polygon(scene)
        things: list[FurnitureItem | Obstacle] = [*scene.items, *scene.obstacles]
        solids = [make_solid(s) for s in things if s.id != new.id]
        gap = check_face(target, Face.FRONT, 5000, solids, room).free_mm
        wanted = new.depth_mm + needs
        extra = f" plus {round(needs / 10)} cm to open it" if needs else ""
        return (
            f"The clear space in front of {target.name} is {round(gap / 10)} cm deep; "
            f"{new.name} needs {round(new.depth_mm / 10)} cm{extra} ({round(wanted / 10)} cm), "
            f"and moving up to two other pieces didn't make room."
        )
    if relation is Relation.BESIDE and target is not None:
        return (
            f"Neither side of {target.name} has {round(new.width_mm / 10)} cm of clear wall for "
            f"{new.name}, even with up to two other pieces moved."
        )
    return f"No spot for {new.name} passes the fit check, even with up to two other pieces moved."


def _describe(scene: SceneDocument, item: FurnitureItem) -> str:
    """Where a piece stands, in words: against which wall."""
    room = room_polygon(scene)
    for index in range(len(scene.room.vertices)):
        frame = wall_frame(scene, index)
        edge = [frame.point(0), frame.point(frame.length)]
        if LineString(edge).distance(make_solid(item).shape) < 2:
            letter = chr(65 + index) if index < 26 else f"#{index + 1}"
            return f"against wall {letter}"
    del room
    return "in the room"


def place_new_item(
    scene: SceneDocument,
    new: FurnitureItem,
    relation: Relation = Relation.ANYWHERE,
    *,
    target_id: str | None = None,
    wall: int | None = None,
    allow_rearrange: bool = True,
) -> PlacementPlan:
    new = with_typical_access(new)
    target = next((i for i in scene.items if i.id == target_id), None)
    search = _Search(scene, new, target.id if target else None)
    spots = _spots(scene, new, relation, target, wall)
    others = list(scene.items)

    def plan(
        tier: Tier,
        items: list[FurnitureItem],
        found: tuple[SceneDocument, ValidationReport],
        moved_ids: list[str],
    ) -> PlacementPlan:
        return PlacementPlan(
            found=True,
            tier=tier,
            disruptive=tier is Tier.REARRANGED,
            scene=found[0],
            report=found[1],
            moved_ids=moved_ids,
            reason=None,
            alternatives=[],
            engine_calls=search.calls,
        )

    # 1. Nothing else moves.
    in_the_way: list[tuple[FurnitureItem, list[FurnitureItem]]] = []
    for spot in spots:
        if search.out_of_budget():
            break
        blockers = search.blockers(spot, others)
        if blockers is None:
            continue
        if not blockers:
            found = search.accept([*others, spot])
            if found:
                return plan(Tier.NO_MOVES, [], found, [])
        elif len(blockers) <= 2:
            in_the_way.append((spot, blockers))

    # 2 and 3. One piece, then two pieces, make way. Fewest and smallest moves first.
    for count, tier in ((1, Tier.ONE_MOVE), (2, Tier.TWO_MOVES)):
        best: tuple[float, tuple[SceneDocument, ValidationReport], list[str]] | None = None
        for spot, blockers in in_the_way:
            if len(blockers) != count or search.out_of_budget():
                continue
            ids = {b.id for b in blockers}
            staying = [i for i in others if i.id not in ids]
            first, *rest = blockers
            for a in search.moves_for(first, [*staying, spot]):
                if search.out_of_budget():
                    break
                seconds = list(search.moves_for(rest[0], [*staying, spot, a])) if rest else [None]
                for b in seconds:
                    if search.out_of_budget():
                        break
                    candidate = [*staying, spot, a, *([b] if b else [])]
                    found = search.accept(candidate)
                    if found:
                        cost = movement_cost(scene, found[0])
                        if best is None or cost < best[0]:
                            best = (cost, found, sorted(ids))
                        break
                if best is not None:
                    break
            if best is not None and best[0] < 1.0:
                break  # a small move is good enough; stop looking
        if best is not None:
            return plan(tier, [], best[1], best[2])

    alternatives = []
    if relation is not Relation.ANYWHERE:
        for spot in _spots(scene, new, Relation.ANYWHERE, None, None)[:60]:
            if search.calls >= MAX_ENGINE_CALLS + 40:
                break
            blockers = search.blockers(spot, others)
            if blockers == [] and search.accept([*others, spot]):
                alternatives.append(f"It fits with nothing moved {_describe(scene, spot)}.")
                break

    # 4. A whole new arrangement, only if allowed, and marked as disruptive.
    if allow_rearrange and spots:
        with_new = scene.model_copy(update={"items": [*others, spots[0]]})
        result = generate_layouts(with_new, seed=0, count=1, time_limit_s=TIME_LIMIT_S)
        if result.options:
            option = result.options[0]
            moved_ids = sorted(op.item_id for op in option.operations if op.item_id != new.id)
            return PlacementPlan(
                found=True,
                tier=Tier.REARRANGED,
                disruptive=True,
                scene=option.scene,
                report=option.report,
                moved_ids=moved_ids,
                reason=None,
                alternatives=alternatives,
                engine_calls=search.calls,
            )

    return PlacementPlan(
        found=False,
        tier=None,
        disruptive=False,
        scene=None,
        report=None,
        moved_ids=[],
        reason=_why_not(scene, new, relation, target),
        alternatives=alternatives,
        engine_calls=search.calls,
    )


__all__ = ["PlacementPlan", "Relation", "Tier", "place_new_item", "Placement"]
