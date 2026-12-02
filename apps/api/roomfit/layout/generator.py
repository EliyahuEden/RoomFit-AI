"""Budgeted, seeded backtracking search for whole-room arrangements.

1. Every unlocked piece of furniture except rugs is arranged; locked items,
   rugs and obstacles stay where they are.
2. Each item gets candidate positions (placements.py), and any that already
   break a rule against the fixed things are dropped.
3. The most constrained item goes first. Each new position must not overlap
   what is placed and must leave every placed item some access face clear.
   After each large item, the real engine checks the partial room: every
   check is monotonic, so an error now cannot be fixed by adding furniture.
4. A complete arrangement is kept only if the real engine finds no error.
5. Positions that suit each piece are tried first: backs against walls, bedside
   tables at the head of the bed, chairs at tables, a coffee table in front of
   the sofa. Pieces that go with another are placed after it.
6. Up to POOL_SIZE distinct arrangements are collected, then each profile
   (Space optimised, Functional, Balanced) takes the one its design rules score
   highest. The rules rank arrangements; they never decide what fits.

The search is deterministic for a given seed and node budget. A time limit is a
safety net; if it ends a search, the result says so, because a timed-out search
may not replay exactly.
"""

import math
import random
import time
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from roomfit.geometry import validate_scene
from roomfit.geometry.checks.access import check_face
from roomfit.geometry.checks.doors import door_movement
from roomfit.geometry.models import Door, FurnitureItem, ItemKind, Obstacle, SceneDocument
from roomfit.geometry.report import Severity, ValidationReport
from roomfit.geometry.shapes import (
    AREA_TOLERANCE_MM2,
    Solid,
    make_solid,
    room_polygon,
    shares_area,
    wall_frame,
)
from roomfit.layout.design_rules import DesignScore, design_score, profiles
from roomfit.layout.feasibility import impossibility_reasons
from roomfit.layout.placements import (
    Placement,
    candidate_placements,
    companion_placements,
    desk_placements,
)
from roomfit.layout.scores import LayoutScores, score
from roomfit.layout.semantics import Function, item_function
from roomfit.proposals.operations import MoveItem

MAX_ARRANGED_ITEMS = 20
MAX_OPTIONS = 3
# Distinct valid arrangements collected before the profiles choose among them.
POOL_SIZE = 8
# The order options are offered in, and which profile each option is for.
PROFILE_ORDER = ("functional", "space", "balanced")
# Pieces placed after the piece they go with, so they can be placed beside it.
_COMPANIONS = {
    Function.BEDSIDE_TABLE: Function.BED,
    Function.COFFEE_TABLE: Function.SOFA,
    Function.DESK_CHAIR: Function.DESK,
    Function.DINING_CHAIR: Function.DINING_TABLE,
    Function.TV_UNIT: Function.SOFA,
}
DEFAULT_NODE_BUDGET = 40_000
DEFAULT_TIME_LIMIT_S = 10.0
# Footprints at least this large count as major items for telling options apart.
MAJOR_AREA_MM2 = 250_000
# A major item that moves further than this makes a layout distinct (plan D7).
DISTINCT_MOVE_MM = 500
# Engine calls cost far more than a cheap check; they count this many nodes.
ENGINE_CALL_COST = 25


class LayoutOutcome(StrEnum):
    FOUND = "found"
    PROVEN_INFEASIBLE = "proven_infeasible"
    NONE_FOUND = "none_found"


class StopReason(StrEnum):
    ENOUGH = "enough_found"
    EXHAUSTED = "all_positions_tried"
    NODE_BUDGET = "node_budget"
    TIME_LIMIT = "time_limit"
    NOT_RUN = "not_run"


class LayoutOption(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    label: str
    # The profile this option is best for, e.g. "functional", with its name and
    # what it aims for.
    profile: str
    profile_label: str
    profile_summary: str
    operations: list[MoveItem]
    scene: SceneDocument
    report: ValidationReport
    scores: LayoutScores
    # The design rules for this option's profile, with the measurement behind each.
    design: DesignScore


class LayoutResult(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    outcome: LayoutOutcome
    options: list[LayoutOption]
    # Why it is impossible (proven_infeasible) or why nothing was returned.
    reasons: list[str]
    stopped_by: StopReason
    # Items arranged and kept in place, by id.
    arranged_ids: list[str]
    kept_ids: list[str]
    nodes: int
    seed: int


class _OutOfBudget(Exception):
    def __init__(self, reason: StopReason) -> None:
        self.reason = reason


class _Search:
    def __init__(
        self,
        scene: SceneDocument,
        movable: list[FurnitureItem],
        seed: int,
        node_budget: int,
        deadline: float,
    ) -> None:
        self.scene = scene
        self.room = room_polygon(scene)
        self.seed = seed
        self.node_budget = node_budget
        self.deadline = deadline
        self.nodes = 0
        moving = {item.id for item in movable}
        self.kept_items = [item for item in scene.items if item.id not in moving]
        fixed_sources: list[FurnitureItem | Obstacle] = [*self.kept_items, *scene.obstacles]
        self.fixed: list[Solid] = [make_solid(s) for s in fixed_sources]
        self.fixed_blockers = [s for s in self.fixed if s.blocks_person()]
        self.doors = [
            (o, wall_frame(scene, o.wall_index)) for o in scene.room.openings if isinstance(o, Door)
        ]
        # Kept items' access must stay possible; they are checked like placed ones.
        self.kept_access = [
            Placement(item=item, wall=None, face="kept", corner=False)
            for item in self.kept_items
            if item.access
        ]
        # A walking route is the only check that is not local, so partial
        # engine checks are only worth their cost when it is on.
        self.route_check = scene.rules.walkway_width_mm is not None and bool(self.doors)
        self.candidates = {item.id: self._usable(item) for item in movable}
        present = {item_function(i) for i in scene.items}
        # Pieces that others stand beside (a bed with bedside tables) need room
        # around them, so they try spots away from corners first.
        self.hosts = {host for companion, host in _COMPANIONS.items() if companion in present}
        self.companions: dict[Function, list[FurnitureItem]] = {}
        for item in movable:
            host_role = _COMPANIONS.get(item_function(item))
            if host_role is not None:
                self.companions.setdefault(host_role, []).append(item)
        self._companion_room: dict[tuple[float, float, int], int] = {}
        self.order = sorted(
            movable,
            key=lambda i: (
                # Companions after their host, so they can stand beside it.
                _COMPANIONS.get(item_function(i)) in present,
                i.kind is ItemKind.CHAIR,  # chairs last: they can pull up to a desk
                len(self.candidates[i.id]),
                -i.width_mm * i.depth_mm,
                i.id,
            ),
        )
        self.major = {
            i.id
            for i in movable
            if i.kind is not ItemKind.CHAIR and i.width_mm * i.depth_mm >= MAJOR_AREA_MM2
        } or {i.id for i in movable}

    # ------------------------------------------------------------ static checks

    def _usable(self, item: FurnitureItem) -> list[Placement]:
        return [p for p in candidate_placements(item, self.scene) if self._fits_alone(p)]

    def _fits_alone(self, p: Placement) -> bool:
        if p.solid.shape.difference(self.room).area > AREA_TOLERANCE_MM2:
            return False
        for other in self.fixed:
            if other.is_rug or not p.solid.occupies(other.bottom, other.top):
                continue
            if shares_area(p.solid.shape, other.shape):
                return False
        for door, frame in self.doors:
            if door_movement(door, frame, [p.solid], self.room):
                return False
        for requirement in p.item.access:
            if not any(
                check_face(p.item, face, requirement.depth_mm, self.fixed, self.room).free_mm
                >= requirement.depth_mm
                for face in requirement.faces
            ):
                return False
        return all(self._access_ok(kept, [p.solid]) for kept in self.kept_access)

    def _room_for_companions(self, p: Placement) -> int:
        """For a host such as a bed: how many of its companions' spots are free here."""
        if item_function(p.item) not in self.hosts:
            return 0
        if p.key not in self._companion_room:
            free = 0
            for companion in self.companions.get(item_function(p.item), []):
                for spot in companion_placements(companion, [p.item], self.room):
                    if self._fits_alone(spot) and self._fits_with(spot, [p]):
                        free += 1
            self._companion_room[p.key] = free
        return self._companion_room[p.key]

    # ------------------------------------------------------------ partial checks

    def _access_ok(self, p: Placement, placed: list[Solid]) -> bool:
        blockers = [s for s in (*self.fixed_blockers, *placed) if s.blocks_person()]
        for _depth, faces in p.zones:
            if not any(
                zone.difference(self.room).area <= AREA_TOLERANCE_MM2
                and not any(b.id != p.item.id and shares_area(zone, b.shape) for b in blockers)
                for _face, zone in faces
            ):
                return False
        return True

    def _fits_with(self, p: Placement, placed: list[Placement]) -> bool:
        for other in placed:
            if not p.solid.occupies(other.solid.bottom, other.solid.top):
                continue
            if shares_area(p.solid.shape, other.solid.shape):
                return False
        solids = [q.solid for q in placed] + [p.solid]
        touched = [
            q
            for q in (*self.kept_access, *placed)
            if any(shares_area(zone, p.solid.shape) for _d, faces in q.zones for _f, zone in faces)
        ]
        return all(self._access_ok(q, solids) for q in (p, *touched))

    def _scene_with(self, placed: list[Placement]) -> SceneDocument:
        return self.scene.model_copy(
            update={"items": [*self.kept_items, *(p.item for p in placed)]}
        )

    def _engine_errors(self, placed: list[Placement]) -> tuple[bool, ValidationReport]:
        self._tick(ENGINE_CALL_COST)
        report = validate_scene(self._scene_with(placed))
        return any(i.severity is Severity.ERROR for i in report.issues), report

    def _tick(self, cost: int = 1) -> None:
        self.nodes += cost
        if self.nodes > self.node_budget:
            raise _OutOfBudget(StopReason.NODE_BUDGET)
        if time.monotonic() > self.deadline:
            raise _OutOfBudget(StopReason.TIME_LIMIT)

    # ------------------------------------------------------------ search

    def signature(self, placed: list[Placement]) -> dict[str, Placement]:
        return {p.item.id: p for p in placed if p.item.id in self.major}

    def distinct(self, placed: list[Placement], found: list[list[Placement]]) -> bool:
        mine = self.signature(placed)
        for other in found:
            theirs = self.signature(other)
            if not any(_differs(mine[i], theirs[i]) for i in mine):
                return False
        return True

    def run_once(
        self, rng: random.Random, found: list[list[Placement]], restart_budget: int
    ) -> tuple[list[Placement], ValidationReport] | None:
        """Depth-first until a valid arrangement distinct from `found`."""
        used_before = {(p.item.id, p.wall, p.item.rotation_deg) for option in found for p in option}
        limit = self.nodes + restart_budget

        def ordered(item: FurnitureItem, placed: list[Placement]) -> list[Placement]:
            options = list(self.candidates[item.id])
            hosts = [*self.kept_items, *(q.item for q in placed)]
            options = [
                p for p in companion_placements(item, hosts, self.room) if self._fits_alone(p)
            ] + options
            if item.kind is ItemKind.CHAIR:
                options = [
                    p for p in desk_placements(item, placed) if self._fits_alone(p)
                ] + options
            keyed = [
                (
                    # Try positions other options already used last, for variety.
                    (p.item.id, p.wall, p.item.rotation_deg) in used_before
                    and item.id in self.major,
                    p.face not in ("desk", "companion"),
                    p.wall is None,
                    # A piece's back against the wall is how most furniture stands.
                    p.face != "back",
                    -self._room_for_companions(p),
                    p.corner if item_function(item) in self.hosts else not p.corner,
                    rng.random(),
                    p,
                )
                for p in options
            ]
            keyed.sort(key=lambda k: k[:-1])
            return [k[-1] for k in keyed]

        def descend(
            depth: int, placed: list[Placement]
        ) -> tuple[list[Placement], ValidationReport] | None:
            if self.nodes > limit:
                return None
            if depth == len(self.order):
                errors, report = self._engine_errors(placed)
                if errors or not self.distinct(placed, found):
                    return None
                return list(placed), report
            item = self.order[depth]
            for p in ordered(item, placed):
                self._tick()
                if not self._fits_with(p, placed):
                    continue
                placed.append(p)
                if (
                    self.route_check
                    and item.id in self.major
                    and depth < len(self.order) - 1
                    and self._engine_errors(placed)[0]
                ):
                    placed.pop()
                    continue
                result = descend(depth + 1, placed)
                placed.pop()
                if result:
                    return result
                if self.nodes > limit:
                    return None
            return None

        return descend(0, [])


def _choose(
    before: SceneDocument,
    candidates: list[tuple[SceneDocument, list[MoveItem], ValidationReport]],
    count: int,
) -> list[LayoutOption]:
    """Profiles choose in turn: Functional takes the arrangement its rules score
    highest, then Space the best of the rest, then Balanced. So each option is
    the best by its own profile of itself and every option after it."""
    chosen: list[LayoutOption] = []
    left = list(candidates)
    for label, name in zip("ABC", PROFILE_ORDER[:count], strict=False):
        if not left:
            break
        scored = [
            (design_score(c[0], name, report=c[2], before=before), index)
            for index, c in enumerate(left)
        ]
        # Ties go to the earlier find, so results replay exactly.
        best, index = max(scored, key=lambda s: (s[0].total, -s[1]))
        candidate, operations, report = left.pop(index)
        profile = profiles()[name]
        chosen.append(
            LayoutOption(
                label=label,
                profile=name,
                profile_label=profile.label,
                profile_summary=profile.summary,
                operations=operations,
                scene=candidate,
                report=report,
                scores=score(candidate),
                design=best,
            )
        )
    return chosen


def _differs(a: Placement, b: Placement) -> bool:
    if a.wall != b.wall or a.item.rotation_deg != b.item.rotation_deg:
        return True
    moved_by = math.hypot(a.item.x_mm - b.item.x_mm, a.item.y_mm - b.item.y_mm)
    return moved_by > DISTINCT_MOVE_MM


def _operations(scene: SceneDocument, placed: list[Placement]) -> list[MoveItem]:
    before = {item.id: item for item in scene.items}
    operations = []
    for p in sorted(placed, key=lambda q: q.item.id):
        old = before[p.item.id]
        if (old.x_mm, old.y_mm, old.rotation_deg) != p.key:
            operations.append(
                MoveItem(
                    op="move_item",
                    item_id=p.item.id,
                    x_mm=p.item.x_mm,
                    y_mm=p.item.y_mm,
                    rotation_deg=p.item.rotation_deg,
                )
            )
    return operations


def generate_layouts(
    scene: SceneDocument,
    *,
    seed: int = 0,
    count: int = MAX_OPTIONS,
    node_budget: int = DEFAULT_NODE_BUDGET,
    time_limit_s: float | None = DEFAULT_TIME_LIMIT_S,
) -> LayoutResult:
    count = max(1, min(count, MAX_OPTIONS))
    movable = sorted(
        (i for i in scene.items if not i.locked and i.kind is not ItemKind.RUG),
        key=lambda i: i.id,
    )
    arranged = [i.id for i in movable]
    kept = sorted(i.id for i in scene.items if i.id not in set(arranged))

    def result(
        outcome: LayoutOutcome,
        reasons: list[str],
        stopped: StopReason,
        options: list[LayoutOption] | None = None,
        nodes: int = 0,
    ) -> LayoutResult:
        return LayoutResult(
            outcome=outcome,
            options=options or [],
            reasons=reasons,
            stopped_by=stopped,
            arranged_ids=arranged,
            kept_ids=kept,
            nodes=nodes,
            seed=seed,
        )

    if not movable:
        return result(
            LayoutOutcome.NONE_FOUND,
            ["There is no unlocked furniture to arrange. Rugs and locked items stay put."],
            StopReason.NOT_RUN,
        )
    if len(movable) > MAX_ARRANGED_ITEMS:
        return result(
            LayoutOutcome.NONE_FOUND,
            [
                f"Arranging more than {MAX_ARRANGED_ITEMS} pieces at once isn't supported. "
                "Lock some to keep them where they are."
            ],
            StopReason.NOT_RUN,
        )
    reasons = impossibility_reasons(scene, movable)
    if reasons:
        return result(LayoutOutcome.PROVEN_INFEASIBLE, reasons, StopReason.NOT_RUN)

    deadline = time.monotonic() + time_limit_s if time_limit_s is not None else float("inf")
    search = _Search(scene, movable, seed, node_budget, deadline)
    stuck = [
        i.name for i in movable if not search.candidates[i.id] and i.kind is not ItemKind.CHAIR
    ]
    if stuck:
        return result(
            LayoutOutcome.NONE_FOUND,
            [
                f"No position tried for {name} works on its own, even in an empty room. "
                "That doesn't prove it can't fit: only some positions are tried."
                for name in stuck
            ],
            StopReason.EXHAUSTED,
        )

    found: list[tuple[list[Placement], ValidationReport]] = []
    stopped = StopReason.EXHAUSTED
    # Each restart has its own share of the budget, so one hard corner of the
    # search cannot use it all.
    restarts = count * 4
    restart_budget = max(1, node_budget // restarts)
    pool = max(count, POOL_SIZE)
    try:
        for restart in range(restarts):
            if len(found) == pool:
                break
            rng = random.Random(f"{seed}:{restart}")
            got = search.run_once(rng, [f[0] for f in found], restart_budget)
            if got:
                found.append(got)
        stopped = StopReason.ENOUGH if len(found) >= count else StopReason.NODE_BUDGET
    except _OutOfBudget as stop:
        stopped = StopReason.ENOUGH if len(found) >= count else stop.reason

    candidates = []
    for placed, report in found:
        operations = _operations(scene, placed)
        if operations:  # the current arrangement is not a suggestion
            candidates.append((search._scene_with(placed), operations, report))
    options = _choose(scene, candidates, count)

    if options:
        return result(LayoutOutcome.FOUND, [], stopped, options, search.nodes)
    why = {
        StopReason.TIME_LIMIT: "The search ran out of time.",
        StopReason.NODE_BUDGET: "The search tried as many positions as it is allowed to.",
    }.get(stopped, "Every combination of the positions tried was checked.")
    return result(
        LayoutOutcome.NONE_FOUND,
        [f"No arrangement was found. {why} This doesn't prove that none exists."],
        stopped,
        nodes=search.nodes,
    )
