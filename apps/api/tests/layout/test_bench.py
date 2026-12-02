"""The layout benchmark (evals/layout_bench): design expectations, not just fit.

Every option must pass the engine. The Functional option must also do what a
designer would expect in that room, the three profiles must differ, and each
profile's option must be the best of the three by its own rules.
"""

import math
from functools import cache

import pytest
from shapely.geometry import LineString

from evals.layout_bench.rooms import ROOMS, BenchRoom
from roomfit.geometry import validate_scene
from roomfit.geometry.footprint import footprint
from roomfit.geometry.models import FurnitureItem, SceneDocument
from roomfit.geometry.report import Severity
from roomfit.geometry.shapes import room_polygon
from roomfit.layout import LayoutOutcome, LayoutResult, generate_layouts
from roomfit.layout.design_rules import design_score
from roomfit.layout.semantics import Function, is_tall, item_function

SOLVABLE = [r for r in ROOMS if r.kind == "solvable"]


@cache
def run(name: str) -> LayoutResult:
    room = next(r for r in ROOMS if r.name == name)
    return generate_layouts(room.scene, seed=0, time_limit_s=None)


def of(scene: SceneDocument, function: Function) -> list[FurnitureItem]:
    return [i for i in scene.items if item_function(i) is function]


def back_gap(scene: SceneDocument, item: FurnitureItem) -> float:
    c = footprint(item)
    return float(LineString([c[0], c[1]]).distance(room_polygon(scene).exterior))


def local(host: FurnitureItem, x: float, y: float) -> tuple[float, float]:
    r = math.radians(host.rotation_deg)
    dx, dy = x - host.x_mm, y - host.y_mm
    return dx * math.cos(r) + dy * math.sin(r), -dx * math.sin(r) + dy * math.cos(r)


def expectation_problem(expect: str, s: SceneDocument) -> str | None:
    if expect == "headboard_on_wall":
        gaps = [back_gap(s, b) for b in of(s, Function.BED)]
        return None if all(g <= 30 for g in gaps) else f"headboard {max(gaps):.0f} mm off the wall"
    if expect == "bedside_tables_at_bed":
        bed = of(s, Function.BED)[0]
        for table in of(s, Function.BEDSIDE_TABLE):
            lx, ly = local(bed, table.x_mm, table.y_mm)
            beside = abs(lx) - bed.width_mm / 2 - table.width_mm / 2
            if not (0 <= beside <= 100 and ly < -bed.depth_mm / 2 + 600):
                return f"{table.name} is not beside the head of the bed"
        return None
    if expect == "chair_at_desk":
        desk = of(s, Function.DESK)[0]
        chair = of(s, Function.DESK_CHAIR)[0]
        lx, ly = local(desk, chair.x_mm, chair.y_mm)
        ok = abs(lx) < desk.width_mm / 2 and 0 < ly - desk.depth_mm / 2 < 700
        return None if ok else "the chair is not at the desk"
    if expect == "tall_against_wall":
        gaps = [(back_gap(s, i), i.name) for i in s.items if is_tall(i)]
        bad = [name for gap, name in gaps if gap > 30]
        return None if not bad else f"not against a wall: {', '.join(bad)}"
    if expect == "coffee_table_in_reach":
        sofa = of(s, Function.SOFA)[0]
        table = of(s, Function.COFFEE_TABLE)[0]
        c = footprint(sofa)
        from shapely.geometry import Polygon

        gap = LineString([c[2], c[3]]).distance(Polygon(footprint(table)))
        return None if 300 <= gap <= 550 else f"coffee table {gap:.0f} mm from the sofa"
    if expect == "sofa_faces_tv":
        rule = next(r for r in design_score(s, "functional").rules if r.rule == "sofa_faces_tv")
        return None if rule.score >= 0.8 else rule.detail
    if expect == "dining_chairs_at_table":
        rule = next(r for r in design_score(s, "functional").rules if r.rule == "dining_chairs")
        return None if rule.score == 1 else rule.detail
    raise AssertionError(f"unknown expectation {expect}")


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_every_option_passes_the_engine(room: BenchRoom) -> None:
    result = run(room.name)
    assert result.outcome is LayoutOutcome.FOUND, result.reasons
    for option in result.options:
        errors = [
            i.message for i in validate_scene(option.scene).issues if i.severity is Severity.ERROR
        ]
        assert errors == []


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_the_functional_option_follows_design_rules(room: BenchRoom) -> None:
    functional = next(o for o in run(room.name).options if o.profile == "functional")
    problems = [p for e in room.functional if (p := expectation_problem(e, functional.scene))]
    assert problems == []


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_three_profiles_each_choosing_its_best_in_turn(room: BenchRoom) -> None:
    """Functional chooses first, then Space from what is left, then Balanced."""
    options = run(room.name).options
    assert [o.profile for o in options] == ["functional", "space", "balanced"]
    for index, option in enumerate(options):
        assert all(rule.detail for rule in option.design.rules)  # every score says why
        for later in options[index + 1 :]:
            theirs = design_score(
                later.scene, option.profile, report=later.report, before=room.scene
            ).total
            assert option.design.total >= theirs - 1e-9, (option.profile, later.profile)


def test_space_keeps_more_floor_clear_than_functional_in_half_the_rooms() -> None:
    # Not every room: when one arrangement is best at both, Functional (which
    # chooses first) takes it and Space gets the runner-up. See docs/08.
    wins = 0
    for room in SOLVABLE:
        options = {o.profile: o for o in run(room.name).options}
        if (
            options["space"].scores.open_floor_area_mm2
            >= options["functional"].scores.open_floor_area_mm2
        ):
            wins += 1
    assert wins >= len(SOLVABLE) // 2


def test_the_impossible_room_is_explained() -> None:
    room = next(r for r in ROOMS if r.kind == "impossible")
    result = run(room.name)
    assert result.options == []
    assert result.outcome in (LayoutOutcome.PROVEN_INFEASIBLE, LayoutOutcome.NONE_FOUND)
    assert result.reasons
