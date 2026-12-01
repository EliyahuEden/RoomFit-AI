"""The layout generator against the benchmark rooms, plus its proofs and limits."""

import math
from functools import cache

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from roomfit.geometry import validate_scene
from roomfit.geometry.models import ItemKind, SceneDocument
from roomfit.geometry.report import Severity
from roomfit.layout import (
    MAX_ARRANGED_ITEMS,
    LayoutOutcome,
    LayoutResult,
    StopReason,
    generate_layouts,
)
from roomfit.layout.feasibility import impossibility_reasons
from roomfit.layout.generator import DISTINCT_MOVE_MM, MAJOR_AREA_MM2
from roomfit.proposals.operations import apply_operations
from tests.layout.rooms import ROOMS, Room, door, item, rect, scene

SOLVABLE = [r for r in ROOMS if r.kind in ("feasible", "crowded")]


@cache
def run(name: str, seed: int = 0) -> LayoutResult:
    room = next(r for r in ROOMS if r.name == name)
    # No time limit, so results replay exactly on any machine.
    return generate_layouts(room.scene, seed=seed, time_limit_s=None)


def errors(scene: SceneDocument) -> list[str]:
    return [i.message for i in validate_scene(scene).issues if i.severity is Severity.ERROR]


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_every_returned_layout_passes_the_engine(room: Room) -> None:
    result = run(room.name)
    for option in result.options:
        assert errors(option.scene) == []
        # The same holds for the scene a proposal builds from the operations.
        proposed = apply_operations(room.scene, list(option.operations))
        assert errors(proposed) == []
        assert option.report.status == validate_scene(proposed).status


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_only_unlocked_furniture_moves_and_nothing_else_changes(room: Room) -> None:
    result = run(room.name)
    kept = {i.id for i in room.scene.items if i.locked or i.kind is ItemKind.RUG}
    assert set(result.kept_ids) == kept
    for option in result.options:
        assert option.operations
        assert all(op.op == "move_item" for op in option.operations)
        assert not kept & {op.item_id for op in option.operations}
        proposed = apply_operations(room.scene, list(option.operations))
        assert proposed.room == room.scene.room
        assert proposed.obstacles == room.scene.obstacles
        assert proposed.rules == room.scene.rules
        before = {i.id: i for i in room.scene.items}
        for after in proposed.items:
            original = before[after.id]
            assert after.model_dump(exclude={"x_mm", "y_mm", "rotation_deg"}) == (
                original.model_dump(exclude={"x_mm", "y_mm", "rotation_deg"})
            )


@pytest.mark.parametrize("name", ["bedroom", "crowded bedroom", "L-shaped bedroom"])
def test_the_same_seed_gives_the_same_layouts(name: str) -> None:
    room = next(r for r in ROOMS if r.name == name)
    first = generate_layouts(room.scene, seed=7, time_limit_s=None)
    again = generate_layouts(room.scene, seed=7, time_limit_s=None)
    assert first.model_dump() == again.model_dump()


def test_a_different_seed_can_give_different_layouts() -> None:
    seeds = {
        tuple(op.model_dump_json() for o in run("studio", seed).options for op in o.operations)
        for seed in range(3)
    }
    assert len(seeds) > 1


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_options_are_distinct(room: Room) -> None:
    options = run(room.name).options
    movable = [i for i in room.scene.items if not i.locked and i.kind is not ItemKind.RUG]
    major = {
        i.id
        for i in movable
        if i.kind is not ItemKind.CHAIR and i.width_mm * i.depth_mm >= MAJOR_AREA_MM2
    } or {i.id for i in movable}
    for a_index, a in enumerate(options):
        for b in options[a_index + 1 :]:
            pa = {i.id: i for i in a.scene.items}
            pb = {i.id: i for i in b.scene.items}
            assert any(
                pa[i].rotation_deg != pb[i].rotation_deg
                or math.dist((pa[i].x_mm, pa[i].y_mm), (pb[i].x_mm, pb[i].y_mm)) > DISTINCT_MOVE_MM
                or _wall(a.scene, pa[i]) != _wall(b.scene, pb[i])
                for i in major
            ), f"options {a.label} and {b.label} are near-duplicates"


def _wall(scene: SceneDocument, furniture: object) -> int | None:
    # Recomputed independently: the wall an item's footprint touches first, if any.
    from roomfit.geometry.shapes import make_solid, room_polygon

    shape = make_solid(furniture).shape  # type: ignore[arg-type]
    edges = room_polygon(scene).exterior
    vertices = list(edges.coords)[:-1]
    from shapely.geometry import LineString

    for index in range(len(vertices)):
        wall = LineString([vertices[index], vertices[(index + 1) % len(vertices)]])
        if shape.intersection(wall).length > 1:
            return index
    return None


def test_benchmark_gates() -> None:
    """Plan 05: on solvable rooms, one option in 90% and two distinct in 80%."""
    results = [run(r.name) for r in SOLVABLE]
    at_least_one = sum(len(r.options) >= 1 for r in results) / len(results)
    at_least_two = sum(len(r.options) >= 2 for r in results) / len(results)
    assert at_least_one >= 0.9
    assert at_least_two >= 0.8


@pytest.mark.parametrize("room", [r for r in ROOMS if r.kind == "impossible"], ids=lambda r: r.name)
def test_impossible_rooms_are_proven_impossible(room: Room) -> None:
    result = run(room.name)
    assert result.outcome is LayoutOutcome.PROVEN_INFEASIBLE
    assert result.reasons
    assert result.options == []


@pytest.mark.parametrize("room", SOLVABLE, ids=lambda r: r.name)
def test_no_solvable_room_is_called_impossible(room: Room) -> None:
    movable = [i for i in room.scene.items if not i.locked and i.kind is not ItemKind.RUG]
    assert impossibility_reasons(room.scene, movable) == []
    assert run(room.name).outcome is LayoutOutcome.FOUND


def test_an_unproven_dead_end_says_none_found_not_impossible() -> None:
    result = run("wardrobe never fits")
    assert result.outcome is LayoutOutcome.NONE_FOUND
    assert "doesn't prove" in result.reasons[0]
    assert result.stopped_by in (StopReason.NODE_BUDGET, StopReason.EXHAUSTED)


@settings(max_examples=60, deadline=None)
@given(
    xs=st.lists(st.integers(300, 3700), min_size=3, max_size=3),
    ys=st.lists(st.integers(300, 2700), min_size=3, max_size=3),
    rotations=st.lists(st.sampled_from([0, 90, 180, 270]), min_size=3, max_size=3),
)
def test_a_room_that_already_fits_is_never_proven_impossible(
    xs: list[int], ys: list[int], rotations: list[int]
) -> None:
    sizes = ["double_bed", "wardrobe", "desk"]
    room = scene(
        rect(4000, 3000),
        [
            item(f"i{n}", size, x=x, y=y, rotation=r)
            for n, (size, x, y, r) in enumerate(zip(sizes, xs, ys, rotations, strict=True))
        ],
        openings=[door(2, 3000)],
    )
    if errors(room):
        return
    assert impossibility_reasons(room, list(room.items)) == []


def test_nothing_to_arrange_is_explained() -> None:
    room = scene(rect(3000, 3000), [item("bed", "single_bed", x=450, y=1000, locked=True)])
    result = generate_layouts(room)
    assert result.outcome is LayoutOutcome.NONE_FOUND
    assert result.stopped_by is StopReason.NOT_RUN
    assert "no unlocked furniture" in result.reasons[0]


def test_too_many_pieces_are_refused_before_searching() -> None:
    room = scene(
        rect(9000, 9000),
        [item(f"n{n}", "nightstand") for n in range(MAX_ARRANGED_ITEMS + 1)],
    )
    result = generate_layouts(room)
    assert result.stopped_by is StopReason.NOT_RUN
    assert str(MAX_ARRANGED_ITEMS) in result.reasons[0]


def test_a_small_node_budget_is_respected_and_reported() -> None:
    room = next(r for r in ROOMS if r.name == "wardrobe never fits")
    result = generate_layouts(room.scene, node_budget=500, time_limit_s=None)
    assert result.stopped_by is StopReason.NODE_BUDGET
    # One engine call may overshoot by its own cost, never more.
    assert result.nodes <= 500 + 25
