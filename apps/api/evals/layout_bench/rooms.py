"""The layout benchmark: seven rooms from the product brief.

Each room says what a good arrangement looks like beyond "nothing collides",
as checks code can run. Sizes are generic, not real products. The tests in
tests/layout/test_bench.py run the generator on every room and hold its
options to these expectations.
"""

from dataclasses import dataclass, field
from typing import Any

from roomfit.geometry.models import SceneDocument
from tests.layout.rooms import Json, access, door, obstacle, scene, window

Expect = str  # a named expectation, checked in test_bench.py


def piece(item_id: str, name: str, kind: str, w: int, d: int, h: int, **extra: Any) -> Json:
    return {
        "id": item_id,
        "name": name,
        "kind": kind,
        "width_mm": w,
        "depth_mm": d,
        "height_mm": h,
        "elevation_mm": 0,
        "x_mm": extra.pop("x", 500),
        "y_mm": extra.pop("y", 500),
        "rotation_deg": extra.pop("rotation", 0),
        "dimension_source": "user_confirmed",
        "access": extra.pop("needs", []),
        "locked": extra.pop("locked", False),
        **extra,
    }


def corners(*points: tuple[int, int]) -> list[Json]:
    return [{"x_mm": x, "y_mm": y} for x, y in points]


def rect(w: int, d: int) -> list[Json]:
    return corners((0, 0), (w, 0), (w, d), (0, d))


BED = ("bed", "Double bed", "bed", 1400, 2000, 500)
SIDE_L = ("side_l", "Bedside table left", "storage", 450, 400, 550)
SIDE_R = ("side_r", "Bedside table right", "storage", 450, 400, 550)


@dataclass(frozen=True)
class BenchRoom:
    name: str
    scene: SceneDocument
    # "solvable": options must be found. "impossible": none may be, with reasons.
    kind: str
    # What the Functional option must do.
    functional: list[Expect] = field(default_factory=list)


ROOMS = [
    BenchRoom(
        "small bedroom with bedside tables",
        scene(
            rect(3200, 3400),
            [
                # Bedside tables on both sides block the side zones (each covers
                # a whole side), so this bed can also be reached from its foot.
                piece(*BED, needs=[access(["left", "right", "front"], 500)]),
                piece(*SIDE_L),
                piece(*SIDE_R),
            ],
            openings=[door(2, 2200), window(0, 1000)],
        ),
        "solvable",
        ["headboard_on_wall", "bedside_tables_at_bed"],
    ),
    BenchRoom(
        "bedroom with wardrobe and desk",
        scene(
            rect(3800, 3600),
            [
                piece(*BED, needs=[access(["left", "right"], 500)]),
                piece(
                    "wardrobe",
                    "Wardrobe",
                    "wardrobe",
                    1200,
                    600,
                    2100,
                    needs=[access(["front"], 600)],
                ),
                piece("desk", "Desk", "desk", 1200, 600, 750, needs=[access(["front"], 700)]),
                piece("chair", "Desk chair", "chair", 500, 500, 900),
            ],
            openings=[door(2, 2800), window(1, 1200)],
        ),
        "solvable",
        ["headboard_on_wall", "chair_at_desk", "tall_against_wall"],
    ),
    BenchRoom(
        "living room with TV and dining area",
        scene(
            rect(6000, 4200),
            [
                piece("sofa", "Sofa", "sofa", 2000, 900, 850, needs=[access(["front"], 400)]),
                piece("tv", "TV unit", "storage", 1600, 400, 500),
                piece("coffee", "Coffee table", "table", 1000, 600, 400),
                piece("dining", "Dining table", "table", 1400, 800, 750),
                piece("dc1", "Dining chair 1", "chair", 450, 500, 900),
                piece("dc2", "Dining chair 2", "chair", 450, 500, 900),
            ],
            openings=[door(3, 600), window(0, 2000, 1600)],
        ),
        "solvable",
        ["coffee_table_in_reach", "sofa_faces_tv", "dining_chairs_at_table"],
    ),
    BenchRoom(
        "irregular room with an alcove",
        scene(
            # 400 x 350 cm with a 120 x 70 cm alcove in the top wall.
            corners(
                (0, 700),
                (1400, 700),
                (1400, 0),
                (2600, 0),
                (2600, 700),
                (4000, 700),
                (4000, 4200),
                (0, 4200),
            ),
            [
                piece(*BED, needs=[access(["left", "right"], 500)]),
                piece(
                    "wardrobe",
                    "Wardrobe",
                    "wardrobe",
                    1100,
                    600,
                    2100,
                    needs=[access(["front"], 600)],
                ),
                piece(*SIDE_L),
            ],
            openings=[door(6, 300)],
        ),
        "solvable",
        ["headboard_on_wall", "tall_against_wall"],
    ),
    BenchRoom(
        "compact home office",
        scene(
            rect(2600, 2800),
            [
                piece("desk", "Desk", "desk", 1400, 700, 750, needs=[access(["front"], 700)]),
                piece("chair", "Office chair", "chair", 600, 600, 1000),
                piece(
                    "bookcase",
                    "Bookcase",
                    "storage",
                    800,
                    300,
                    1900,
                    needs=[access(["front"], 500)],
                ),
            ],
            openings=[door(2, 1600), window(1, 900)],
        ),
        "solvable",
        ["chair_at_desk", "tall_against_wall"],
    ),
    BenchRoom(
        "bedroom with a radiator and a column",
        scene(
            rect(3600, 3600),
            [
                piece(*BED, needs=[access(["left", "right"], 500)]),
                piece(*SIDE_L),
                piece(
                    "dresser",
                    "Chest of drawers",
                    "storage",
                    1000,
                    500,
                    900,
                    needs=[access(["front"], 600)],
                ),
            ],
            openings=[door(2, 2600), window(0, 1200)],
            obstacles=[
                obstacle("radiator", 1800, 60, 1200, 120, 600),
                obstacle("column", 3300, 1800, 300, 300, 2600, "column"),
            ],
        ),
        "solvable",
        ["headboard_on_wall"],
    ),
    BenchRoom(
        "room where the furniture cannot fit",
        scene(
            rect(2400, 2600),
            [
                piece(*BED, needs=[access(["left", "right"], 500)]),
                piece(
                    "wardrobe",
                    "Wardrobe",
                    "wardrobe",
                    2000,
                    650,
                    2200,
                    needs=[access(["front"], 600)],
                ),
                piece("desk", "Desk", "desk", 1600, 800, 750, needs=[access(["front"], 700)]),
            ],
            openings=[door(2, 1200)],
        ),
        "impossible",
    ),
]
