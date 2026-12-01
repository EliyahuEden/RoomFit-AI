from roomfit.layout.scores import (
    _largest_rectangle,
    desk_to_window,
    least_spare_access,
    open_floor,
    score,
)
from tests.layout.rooms import access, item, rect, scene, window


def test_largest_rectangle() -> None:
    assert _largest_rectangle([]) == (0, 0)
    assert _largest_rectangle([[False]]) == (0, 0)
    assert _largest_rectangle([[True, True, True, True]]) == (4, 1)
    assert _largest_rectangle([[True], [True], [True]]) == (1, 3)
    grid = [
        [True, True, False],
        [True, True, True],
        [False, True, True],
    ]
    assert _largest_rectangle(grid) in ((2, 2),)


def test_an_empty_room_is_all_open_floor() -> None:
    assert open_floor(scene(rect(4000, 3000), [])) == (4000, 3000)


def test_furniture_against_a_wall_leaves_the_rest_open() -> None:
    room = scene(rect(4000, 3000), [item("w", "wardrobe", x=600, y=300)])
    # The strip below the wardrobe is 4000 x 2400; beside it, 2800 x 3000.
    width, depth = open_floor(room)
    assert width * depth == max(4000 * 2400, 2800 * 3000)


def test_rugs_and_high_shelves_do_not_take_floor() -> None:
    room = scene(
        rect(4000, 3000),
        [
            item("rug", "rug", x=2000, y=1500),
            item("shelf", "bookcase", x=2000, y=1500, elevation_mm=1900, height=400),
        ],
    )
    assert open_floor(room) == (4000, 3000)


def test_spare_access_is_measured_beyond_what_was_asked() -> None:
    # Wardrobe asks for 600 mm in front; 3000 - 600 deep leaves 2400 free, capped at 1000 spare.
    room = scene(rect(4000, 3000), [item("w", "wardrobe", x=600, y=300)])
    assert least_spare_access(room) == 1000
    snug = scene(rect(4000, 1500), [item("w", "wardrobe", x=600, y=300)])
    assert least_spare_access(snug) == 1500 - 600 - 600
    assert least_spare_access(scene(rect(4000, 3000), [item("n", "nightstand")])) is None


def test_desk_to_window() -> None:
    room = scene(
        rect(4000, 3000),
        [item("desk", "desk", x=2000, y=350)],
        openings=[window(0, 1400, 1200)],
    )
    assert desk_to_window(room) == 350
    assert desk_to_window(scene(rect(4000, 3000), [item("d", "desk")])) is None


def test_score_combines_the_measures_without_blending_them() -> None:
    room = scene(
        rect(4000, 3000), [item("w", "wardrobe", x=600, y=300, access=[access(["front"], 600)])]
    )
    scores = score(room)
    assert scores.open_floor_area_mm2 == scores.open_floor_width_mm * scores.open_floor_depth_mm
    assert scores.least_spare_access_mm == 1000
    assert scores.desk_to_window_mm is None
