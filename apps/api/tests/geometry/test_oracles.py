"""Random layouts compared with independent implementations.

None of these oracles uses Shapely or any engine helper.
"""

import math
from collections import deque

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from shapely.geometry import Point, Polygon

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.checks.walkway import walkable_regions
from roomfit.geometry.report import IssueCode
from roomfit.geometry.shapes import make_solid, room_polygon
from tests.geometry.test_models import door_dict, item_dict, scene_dict

ROOM_W, ROOM_D = 4000, 3000
Rect = tuple[int, int, int, int]


@st.composite
def blocks(draw: st.DrawFn) -> Rect:
    """Rectangles on a 200 mm lattice, so no gap is ever close to the test width."""
    x0 = draw(st.integers(0, 18)) * 200
    y0 = draw(st.integers(0, 13)) * 200
    width = draw(st.integers(1, 8)) * 200
    depth = draw(st.integers(1, 8)) * 200
    return x0, y0, min(ROOM_W, x0 + width), min(ROOM_D, y0 + depth)


def item_for(rect: Rect, item_id: str, **overrides: object) -> dict:
    x0, y0, x1, y1 = rect
    return item_dict(
        id=item_id,
        name=item_id,
        kind="other",
        width_mm=x1 - x0,
        depth_mm=y1 - y0,
        x_mm=(x0 + x1) / 2,
        y_mm=(y0 + y1) / 2,
        **overrides,
    )


# ---------------------------------------------------------------- walking routes

# Chosen to be at least 30 mm from every gap the lattice can form, including
# diagonal ones (632, 721, ...).
WALK = 670
STEP = 20


def distance_to_rect(x: float, y: float, rect: Rect) -> float:
    x0, y0, x1, y1 = rect
    return math.hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1))


def grid_components(rects: list[Rect]) -> dict[tuple[int, int], int]:
    """Brute-force flood fill over positions where a disc of width WALK fits."""
    radius = WALK / 2
    free = set()
    for x in range(0, ROOM_W + 1, STEP):
        for y in range(0, ROOM_D + 1, STEP):
            if min(x, y, ROOM_W - x, ROOM_D - y) < radius:
                continue
            if all(distance_to_rect(x, y, r) >= radius for r in rects):
                free.add((x, y))
    labels: dict[tuple[int, int], int] = {}
    count = 0
    for start in sorted(free):
        if start in labels:
            continue
        labels[start] = count
        queue = deque([start])
        while queue:
            x, y = queue.popleft()
            for step in ((STEP, 0), (-STEP, 0), (0, STEP), (0, -STEP)):
                neighbour = (x + step[0], y + step[1])
                if neighbour in free and neighbour not in labels:
                    labels[neighbour] = count
                    queue.append(neighbour)
        count += 1
    return labels


@settings(max_examples=80, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(st.lists(blocks(), max_size=7))
def test_walkable_connectivity_matches_a_flood_fill(rects: list[Rect]) -> None:
    scene = SceneDocument.model_validate(
        scene_dict(*[item_for(r, f"i{n}") for n, r in enumerate(rects)])
    )
    areas: list[Polygon] = walkable_regions(
        room_polygon(scene), [make_solid(i) for i in scene.items], WALK
    )
    labels = grid_components(rects)

    pairs = set()
    for (x, y), label in labels.items():
        point = Point(x, y)
        # The engine's radius is 0.5 mm shorter, so every oracle position is inside.
        homes = [n for n, area in enumerate(areas) if area.distance(point) < 0.2]
        assert len(homes) == 1, f"position {(x, y)} is free but not in one engine region"
        pairs.add((label, homes[0]))

    grid_ids = {g for g, _ in pairs}
    engine_ids = {e for _, e in pairs}
    # One-to-one: the engine neither joins nor splits what the flood fill sees.
    assert len(pairs) == len(grid_ids) == len(engine_ids)


# ---------------------------------------------------------------- door swing

HINGE = (1000, ROOM_D)
LEAF = 900


@settings(max_examples=500, deadline=None)
@given(st.integers(0, 2600), st.integers(1500, 2900), st.integers(10, 600), st.integers(10, 600))
def test_quarter_swing_matches_circle_arithmetic(x0: int, y0: int, w: int, d: int) -> None:
    x1, y1 = x0 + w, min(ROOM_D, y0 + d)
    if y1 - y0 < 10:
        return
    data = scene_dict(item_for((x0, y0, x1, y1), "box"))
    data["room"]["openings"] = [door_dict(wall_index=2, offset_mm=HINGE[0], width_mm=LEAF)]
    report = validate_scene(SceneDocument.model_validate(data))
    blocked = any(i.code is IssueCode.DOOR_SWING_BLOCKED for i in report.issues)

    # The leaf covers a quarter disc: right of the hinge and above the wall.
    near_x = max(x0, HINGE[0])
    overlaps_quadrant = near_x < x1 and y0 < HINGE[1]
    distance = math.hypot(near_x - HINGE[0], HINGE[1] - y1)
    if not overlaps_quadrant or distance >= LEAF + 1:
        assert not blocked
    elif distance <= LEAF - 1 and x1 - near_x >= 1:
        assert blocked


# ---------------------------------------------------------------- access depth

NEEDED = 900


@settings(max_examples=400, deadline=None)
@given(st.lists(st.tuples(st.integers(0, 3000), st.integers(600, 2400)), max_size=4))
def test_free_access_depth_matches_interval_arithmetic(corners: list[tuple[int, int]]) -> None:
    # A unit against the top wall at x 1000..2000, y 0..600, needing space in front.
    subject = item_for(
        (1000, 0, 2000, 600), "unit", access=[{"faces": ["front"], "depth_mm": NEEDED}]
    )
    rects = [(x, y, x + 500, y + 300) for x, y in corners]
    others = [item_for(r, f"other{n}") for n, r in enumerate(rects)]
    report = validate_scene(SceneDocument.model_validate(scene_dict(subject, *others)))

    free = NEEDED
    for x0, y0, x1, _ in rects:
        if x0 < 2000 and x1 > 1000:  # shares the face's span; y0 >= 600 by construction
            free = min(free, y0 - 600)

    found = [i for i in report.issues if i.code is IssueCode.ACCESS_BLOCKED]
    if free >= NEEDED:
        assert not found
    else:
        assert [i.measured_mm for i in found] == [free]


# ---------------------------------------------------------------- monotonicity


@settings(max_examples=60, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(st.lists(blocks(), max_size=5), blocks())
def test_adding_an_obstacle_never_opens_a_route(rects: list[Rect], extra: Rect) -> None:
    def walkable(these: list[Rect]) -> float:
        scene = SceneDocument.model_validate(
            scene_dict(*[item_for(r, f"i{n}") for n, r in enumerate(these)])
        )
        solids = [make_solid(i) for i in scene.items]
        return sum(a.area for a in walkable_regions(room_polygon(scene), solids, WALK))

    assert walkable([*rects, extra]) <= walkable(rects) + 1.0
