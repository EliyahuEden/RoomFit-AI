"""Property tests. The overlap oracle is integer interval arithmetic, independent of Shapely."""

from hypothesis import given, settings
from hypothesis import strategies as st

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.engine import AREA_TOLERANCE_MM2
from roomfit.geometry.report import FitStatus, IssueCode

ROOM_W, ROOM_D = 5000, 4000

# Narrow coordinate ranges on purpose, so overlaps and exact contact happen often.
sizes = st.integers(10, 1500)
rotations = st.sampled_from([0, 90, 180, 270])
items = st.fixed_dictionaries(
    {
        "width_mm": sizes,
        "depth_mm": sizes,
        "x_mm": st.integers(-500, 2500),
        "y_mm": st.integers(-500, 2500),
        "rotation_deg": rotations,
    }
)


def scene_of(*specs: dict) -> SceneDocument:
    return SceneDocument.model_validate(
        {
            "schema_version": 3,
            "display_unit": "cm",
            "obstacles": [],
            "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100},
            "room": {
                "openings": [],
                "features_confirmed": False,
                "vertices": [
                    {"x_mm": 0, "y_mm": 0},
                    {"x_mm": ROOM_W, "y_mm": 0},
                    {"x_mm": ROOM_W, "y_mm": ROOM_D},
                    {"x_mm": 0, "y_mm": ROOM_D},
                ],
                "ceiling_height_mm": 2600,
            },
            "items": [
                {
                    "id": f"item{n}",
                    "name": f"Item {n}",
                    "kind": "other",
                    "height_mm": 500,
                    "elevation_mm": 0,
                    "access": [],
                    "locked": False,
                    "dimension_source": "user_confirmed",
                    **spec,
                }
                for n, spec in enumerate(specs)
            ],
        }
    )


def doubled_extent(spec: dict) -> tuple[int, int, int, int]:
    """Axis-aligned extent in half millimetres, so everything stays an integer."""
    w, d = spec["width_mm"], spec["depth_mm"]
    if spec["rotation_deg"] in (90, 270):
        w, d = d, w
    cx, cy = 2 * spec["x_mm"], 2 * spec["y_mm"]
    return cx - w, cy - d, cx + w, cy + d


def codes(scene: SceneDocument, code: IssueCode) -> list[tuple[str, ...]]:
    return [tuple(i.item_ids) for i in validate_scene(scene).issues if i.code is code]


@settings(max_examples=600, deadline=None)
@given(items, items)
def test_overlap_matches_integer_oracle(a: dict, b: dict) -> None:
    ax0, ay0, ax1, ay1 = doubled_extent(a)
    bx0, by0, bx1, by1 = doubled_extent(b)
    shared_x = max(0, min(ax1, bx1) - max(ax0, bx0))
    shared_y = max(0, min(ay1, by1) - max(ay0, by0))
    expected = shared_x * shared_y / 4 > AREA_TOLERANCE_MM2

    assert bool(codes(scene_of(a, b), IssueCode.ITEM_OVERLAP)) is expected


@settings(max_examples=600, deadline=None)
@given(items)
def test_room_boundary_matches_integer_oracle(a: dict) -> None:
    x0, y0, x1, y1 = doubled_extent(a)
    inside_x = max(0, min(x1, 2 * ROOM_W) - max(x0, 0))
    inside_y = max(0, min(y1, 2 * ROOM_D) - max(y0, 0))
    outside = ((x1 - x0) * (y1 - y0) - inside_x * inside_y) / 4

    assert bool(codes(scene_of(a), IssueCode.OUT_OF_ROOM)) is (outside > AREA_TOLERANCE_MM2)


any_angle = st.fixed_dictionaries(
    {
        "width_mm": sizes,
        "depth_mm": sizes,
        "x_mm": st.integers(500, 2500),
        "y_mm": st.integers(500, 2500),
        "rotation_deg": st.integers(0, 359),
    }
)


@settings(deadline=None)
@given(any_angle, any_angle)
def test_item_order_does_not_change_the_report(a: dict, b: dict) -> None:
    forward = scene_of(a, b)
    backward = forward.model_copy(update={"items": list(reversed(forward.items))})
    key = lambda r: sorted((i.code, tuple(i.item_ids), i.measured_mm) for i in r.issues)  # noqa: E731
    assert key(validate_scene(forward)) == key(validate_scene(backward))


@settings(deadline=None)
@given(any_angle)
def test_a_copy_in_the_same_place_always_overlaps(a: dict) -> None:
    assert codes(scene_of(a, dict(a)), IssueCode.ITEM_OVERLAP) == [("item0", "item1")]


@settings(deadline=None)
@given(any_angle, any_angle)
def test_items_far_apart_never_overlap(a: dict, b: dict) -> None:
    moved = {**b, "x_mm": a["x_mm"] + 5000}
    assert codes(scene_of(a, moved), IssueCode.ITEM_OVERLAP) == []


@settings(deadline=None)
@given(st.lists(any_angle, max_size=5))
def test_never_valid_while_checks_are_missing(specs: list[dict]) -> None:
    report = validate_scene(scene_of(*specs))
    assert report.checks_not_performed
    assert report.status is not FitStatus.VALID


@given(st.lists(any_angle, max_size=5))
def test_json_round_trip_is_lossless(specs: list[dict]) -> None:
    scene = scene_of(*specs)
    assert SceneDocument.model_validate_json(scene.model_dump_json()) == scene
