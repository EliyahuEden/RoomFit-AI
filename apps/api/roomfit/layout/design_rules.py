"""Design rules: measurable preferences that make one arrangement better than another.

Every arrangement scored here has already passed (or will be checked by) the fit
engine. These rules never decide whether something fits; they rank options that
do. Each rule returns a score from 0 to 1 and the measurement behind it, so a
person can see why one option was preferred. Nothing is assumed about sockets,
lighting or anything else the scene does not describe.

The weights per profile live in design_rules.json (versioned).
"""

import json
import math
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from roomfit.geometry.checks.access import check_face
from roomfit.geometry.footprint import Corner, footprint
from roomfit.geometry.models import (
    Face,
    FurnitureItem,
    ItemKind,
    Obstacle,
    SceneDocument,
    Window,
)
from roomfit.geometry.report import IssueCode, ValidationReport
from roomfit.geometry.shapes import Solid, face_rectangle, make_solid, room_polygon, wall_frame
from roomfit.layout.scores import open_floor
from roomfit.layout.semantics import Function, is_tall, item_function

RULES_FILE = Path(__file__).with_name("design_rules.json")


class RuleScore(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    rule: str
    label: str
    score: float  # 0 to 1
    weight: float
    # The measurement behind the score, in plain words.
    detail: str


class DesignScore(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    profile: str
    total: float  # 0 to 1, weighted over the rules that apply
    rules: list[RuleScore]
    moved: int  # pieces moved or turned compared with the room as it was


@dataclass(frozen=True)
class Profile:
    name: str
    label: str
    summary: str
    weights: dict[str, float]


@cache
def profiles() -> dict[str, Profile]:
    data = json.loads(RULES_FILE.read_text(encoding="utf-8"))
    return {
        name: Profile(name, spec["label"], spec["summary"], spec["weights"])
        for name, spec in data["profiles"].items()
    }


@cache
def rules_version() -> str:
    return str(json.loads(RULES_FILE.read_text(encoding="utf-8"))["version"])


def _cm(mm: float) -> str:
    return f"{round(mm / 10)} cm"


def _ramp(value: float, good: float, bad: float) -> float:
    """1 at `good` or better, 0 at `bad` or worse, straight in between."""
    if good == bad:
        return 1.0 if value <= good else 0.0
    t = (value - good) / (bad - good)
    return max(0.0, min(1.0, 1 - t))


class _Room:
    """What every rule needs, computed once per scene."""

    def __init__(self, scene: SceneDocument, report: ValidationReport | None) -> None:
        self.scene = scene
        self.report = report
        self.polygon: Polygon = room_polygon(scene)
        self.boundary = self.polygon.exterior
        self.items = [i for i in scene.items if i.kind is not ItemKind.RUG]
        sources: list[FurnitureItem | Obstacle] = [*self.items, *scene.obstacles]
        self.solids: list[Solid] = [make_solid(s) for s in sources]
        self.by_function: dict[Function, list[FurnitureItem]] = {}
        for item in self.items:
            self.by_function.setdefault(item_function(item), []).append(item)

    def of(self, *functions: Function) -> list[FurnitureItem]:
        return [i for f in functions for i in self.by_function.get(f, [])]

    def back_gap(self, item: FurnitureItem) -> float:
        """How far the back edge is from the nearest wall, in mm."""
        corners = footprint(item)
        return float(LineString([corners[0], corners[1]]).distance(self.boundary))


def _local(item: FurnitureItem, point: Corner) -> Corner:
    """A plan point in the item's own frame (x along its width, y towards its front)."""
    r = math.radians(item.rotation_deg)
    dx, dy = point[0] - item.x_mm, point[1] - item.y_mm
    return (dx * math.cos(r) + dy * math.sin(r), -dx * math.sin(r) + dy * math.cos(r))


def _front(item: FurnitureItem) -> Corner:
    r = math.radians(item.rotation_deg)
    return (-math.sin(r), math.cos(r))


def _angle_to(item: FurnitureItem, point: Corner, direction: Corner) -> float:
    dx, dy = point[0] - item.x_mm, point[1] - item.y_mm
    length = math.hypot(dx, dy) or 1.0
    cos = (dx * direction[0] + dy * direction[1]) / length
    return math.degrees(math.acos(max(-1.0, min(1.0, cos))))


# ---------------------------------------------------------------- the rules
# Each returns (score, detail) or None when it does not apply to this room.

Result = tuple[float, str] | None


def headboard_wall(room: _Room) -> Result:
    beds = room.of(Function.BED)
    if not beds:
        return None
    gaps = [(room.back_gap(b), b) for b in beds]
    score = sum(_ramp(g, 30, 400) for g, _ in gaps) / len(gaps)
    worst, bed = max(gaps, key=lambda g: g[0])
    if worst <= 30:
        return score, f"{bed.name}'s headboard is against a wall."
    return score, f"{bed.name}'s headboard is {_cm(worst)} from the nearest wall."


def bedside_tables(room: _Room) -> Result:
    beds = room.of(Function.BED)
    tables = room.of(Function.BEDSIDE_TABLE)
    if not beds or not tables:
        return None
    scores = []
    misplaced = []
    for table in tables:
        best = 0.0
        for bed in beds:
            lx, ly = _local(bed, (table.x_mm, table.y_mm))
            beside = abs(lx) - bed.width_mm / 2 - min(table.width_mm, table.depth_mm) / 2
            near_head = ly - (-bed.depth_mm / 2)  # 0 at the headboard
            side = _ramp(abs(beside), 60, 400)
            head = _ramp(abs(near_head - 300), 300, 900)
            best = max(best, side * head)
        scores.append(best)
        if best < 0.5:
            misplaced.append(table.name)
    if not misplaced:
        return sum(scores) / len(scores), "Bedside tables stand beside the head of the bed."
    return sum(scores) / len(scores), f"Not beside the head of the bed: {', '.join(misplaced)}."


def wardrobe_open(room: _Room) -> Result:
    stores = room.of(Function.WARDROBE, Function.DRESSER)
    if not stores:
        return None
    frees = [(check_face(s, Face.FRONT, 900, room.solids, room.polygon).free_mm, s) for s in stores]
    score = sum(_ramp(-f, -700, -300) for f, _ in frees) / len(frees)
    least, store = min(frees, key=lambda f: f[0])
    return score, f"{_cm(least)} clear in front of {store.name} to open it (70 cm is comfortable)."


def desk_chair(room: _Room) -> Result:
    desks = room.of(Function.DESK)
    chairs = room.of(Function.DESK_CHAIR)
    if not desks or not chairs:
        return None
    scores = []
    for desk in desks:
        best = 0.0
        for chair in chairs:
            lx, ly = _local(desk, (chair.x_mm, chair.y_mm))
            in_front = ly - desk.depth_mm / 2
            best = max(
                best,
                _ramp(abs(lx), desk.width_mm / 4, desk.width_mm)
                * _ramp(abs(in_front - 250), 250, 900),
            )
        scores.append(best)
    score = sum(scores) / len(scores)
    return (
        score,
        "The chair is at the desk." if score >= 0.7 else "The chair is away from the desk.",
    )


def desk_light(room: _Room) -> Result:
    desks = room.of(Function.DESK)
    windows = [o for o in room.scene.room.openings if isinstance(o, Window)]
    if not desks or not windows:
        return None
    best_score, best_detail = 0.0, ""
    for desk in desks:
        for window in windows:
            frame = wall_frame(room.scene, window.wall_index)
            middle = frame.point(window.offset_mm + window.width_mm / 2)
            distance = math.dist(middle, (desk.x_mm, desk.y_mm))
            # Sitting at the desk, the person faces its back.
            facing = (-_front(desk)[0], -_front(desk)[1])
            angle = _angle_to(desk, middle, facing)
            where = "beside" if 50 <= angle <= 130 else "in front of" if angle < 50 else "behind"
            direction = {"beside": 1.0, "in front of": 0.8, "behind": 0.35}[where]
            score = direction * _ramp(distance, 1200, 4000)
            if score > best_score:
                best_score = score
                best_detail = f"Daylight from {window.name} {where} the desk, {_cm(distance)} away."
    return best_score, best_detail


def sofa_faces_tv(room: _Room) -> Result:
    sofas = room.of(Function.SOFA)
    tvs = room.of(Function.TV_UNIT)
    if not sofas or not tvs:
        return None
    sofa = max(sofas, key=lambda s: s.width_mm)
    tv = min(tvs, key=lambda t: math.dist((t.x_mm, t.y_mm), (sofa.x_mm, sofa.y_mm)))
    angle = _angle_to(sofa, (tv.x_mm, tv.y_mm), _front(sofa))
    return _ramp(angle, 15, 90), f"{sofa.name} faces {round(angle)}° away from {tv.name}."


def coffee_table_gap(room: _Room) -> Result:
    sofas = room.of(Function.SOFA)
    tables = room.of(Function.COFFEE_TABLE)
    if not sofas or not tables:
        return None
    sofa = max(sofas, key=lambda s: s.width_mm)
    front_zone = face_rectangle(sofa, Face.FRONT, 1500)[0]
    best = None
    for table in tables:
        shape = Polygon(footprint(table))
        if not shape.intersects(front_zone):
            continue
        corners = footprint(sofa)
        gap = LineString([corners[2], corners[3]]).distance(shape)
        if best is None or gap < best[0]:
            best = (gap, table)
    if best is None:
        return 0.0, f"No coffee table in front of {sofa.name}."
    gap, table = best
    score = 1.0 if 350 <= gap <= 500 else _ramp(abs(gap - 425) - 75, 0, 300)
    return score, f"{table.name} is {_cm(gap)} from {sofa.name} (35-50 cm is comfortable)."


def dining_chairs(room: _Room) -> Result:
    tables = room.of(Function.DINING_TABLE)
    chairs = room.of(Function.DINING_CHAIR)
    if not tables or not chairs:
        return None
    at_table = 0
    for chair in chairs:
        point = Point(chair.x_mm, chair.y_mm)
        near = min(Polygon(footprint(t)).distance(point) for t in tables)
        # A chair pulled up to a table faces it (its front towards the table).
        facing = any(_angle_to(chair, (t.x_mm, t.y_mm), _front(chair)) < 60 for t in tables)
        if near <= chair.depth_mm and facing:
            at_table += 1
    return at_table / len(chairs), f"{at_table} of {len(chairs)} dining chairs are at the table."


def door_clear(room: _Room) -> Result:
    doors = [o for o in room.scene.room.openings if o.kind == "door"]
    if not doors:
        return None
    shapes = [s.shape for s in room.solids if s.blocks_person()]
    taken = unary_union(shapes) if shapes else None
    fractions = []
    for door in doors:
        frame = wall_frame(room.scene, door.wall_index)
        zone = frame.strip(door.offset_mm, door.offset_mm + door.width_mm, 1000)
        zone = zone.intersection(room.polygon)
        used = zone.intersection(taken).area / zone.area if taken is not None and zone.area else 0.0
        fractions.append((used, door))
    worst, door = max(fractions, key=lambda f: f[0])
    score = sum(1 - f for f, _ in fractions) / len(fractions)
    if worst < 0.01:
        return score, "The space just inside every door is clear."
    return score, f"Furniture fills {round(worst * 100)}% of the metre inside {door.name}."


def walkway(room: _Room) -> Result:
    if room.scene.rules.walkway_width_mm is None or room.report is None:
        return None
    blocked = [i for i in room.report.issues if i.code is IssueCode.WALKWAY_UNREACHABLE]
    if blocked:
        return 0.0, "Part of the room can't be walked to from a door."
    return 1.0, "Every usable side can be walked to from a door."


def tall_storage_wall(room: _Room) -> Result:
    tall = [i for i in room.items if is_tall(i)]
    if not tall:
        return None
    gaps = [(room.back_gap(i), i) for i in tall]
    score = sum(_ramp(g, 50, 400) for g, _ in gaps) / len(gaps)
    worst, item = max(gaps, key=lambda g: g[0])
    if worst <= 50:
        return score, "Tall pieces stand against walls."
    return score, f"{item.name} stands {_cm(worst)} out from the wall."


def open_floor_rule(room: _Room) -> Result:
    width, depth = open_floor(room.scene)
    share = width * depth / room.polygon.area if room.polygon.area else 0.0
    return min(1.0, share / 0.35), f"Largest clear floor area: {width * depth / 1e6:.1f} m²."


RULES = {
    "headboard_wall": ("Headboard against a wall", headboard_wall),
    "bedside_tables": ("Bedside tables at the bed", bedside_tables),
    "wardrobe_open": ("Room to open storage", wardrobe_open),
    "desk_chair": ("Chair at the desk", desk_chair),
    "desk_light": ("Daylight at the desk", desk_light),
    "sofa_faces_tv": ("Sofa facing the TV", sofa_faces_tv),
    "coffee_table_gap": ("Coffee table within reach", coffee_table_gap),
    "dining_chairs": ("Chairs at the dining table", dining_chairs),
    "door_clear": ("Clear space inside doors", door_clear),
    "walkway": ("Walking routes", walkway),
    "tall_storage_wall": ("Tall pieces against walls", tall_storage_wall),
    "open_floor": ("Clear floor", open_floor_rule),
}


def moved_pieces(before: SceneDocument, after: SceneDocument) -> list[FurnitureItem]:
    old = {i.id: i for i in before.items}
    return [
        i
        for i in after.items
        if i.id in old
        and (i.x_mm, i.y_mm, i.rotation_deg)
        != (old[i.id].x_mm, old[i.id].y_mm, old[i.id].rotation_deg)
    ]


def movement_cost(before: SceneDocument, after: SceneDocument) -> float:
    """Metres moved and quarter turns, weighted by how big each moved piece is."""
    old = {i.id: i for i in before.items}
    cost = 0.0
    for item in moved_pieces(before, after):
        was = old[item.id]
        size = math.sqrt(item.width_mm * item.depth_mm) / 1000  # about 1 for a wardrobe
        distance = math.dist((item.x_mm, item.y_mm), (was.x_mm, was.y_mm)) / 1000
        turn = abs((item.rotation_deg - was.rotation_deg + 180) % 360 - 180) / 90
        cost += size * (0.5 + distance + 0.5 * turn)
    return cost


def design_score(
    scene: SceneDocument,
    profile: str = "balanced",
    *,
    report: ValidationReport | None = None,
    before: SceneDocument | None = None,
) -> DesignScore:
    """Score an arrangement for one profile. `before` adds the cost of moving things."""
    weights = profiles()[profile].weights
    room = _Room(scene, report)
    results: list[RuleScore] = []
    for rule, (label, check) in RULES.items():
        outcome = check(room)
        if outcome is not None:
            value, detail = outcome
            results.append(
                RuleScore(
                    rule=rule,
                    label=label,
                    score=round(value, 3),
                    weight=weights.get(rule, 0),
                    detail=detail,
                )
            )
    moved = 0
    if before is not None:
        moved = len(moved_pieces(before, scene))
        cost = movement_cost(before, scene)
        results.append(
            RuleScore(
                rule="movement",
                label="Little moved",
                score=round(1 / (1 + cost), 3),
                weight=weights.get("movement", 0),
                detail="Nothing moved." if not moved else f"{moved} piece(s) moved or turned.",
            )
        )
    total_weight = sum(r.weight for r in results)
    total = sum(r.weight * r.score for r in results) / total_weight if total_weight else 0.0
    return DesignScore(profile=profile, total=round(total, 3), rules=results, moved=moved)
