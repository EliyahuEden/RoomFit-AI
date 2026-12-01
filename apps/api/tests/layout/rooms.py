"""Benchmark rooms for the layout generator.

`feasible` rooms each have a known valid arrangement (checked in the tests), so
the generator should find one. `impossible` rooms are impossible for a reason
the generator can prove. Sizes are generic, not real products.
"""

from dataclasses import dataclass
from typing import Any

from roomfit.geometry.models import SceneDocument

Json = dict[str, Any]


def door(
    wall: int,
    offset: int,
    width: int = 800,
    *,
    hinge: str = "near",
    kind: str = "hinged",
    swing: str = "inward",
    door_id: str = "door",
) -> Json:
    return {
        "kind": "door",
        "id": door_id,
        "name": "Door",
        "wall_index": wall,
        "offset_mm": offset,
        "width_mm": width,
        "height_mm": 2000,
        "door_type": kind,
        "hinge": hinge,
        "swing": swing,
        "open_angle_deg": 90,
        "track_depth_mm": 40 if kind == "sliding" else 0,
    }


def window(wall: int, offset: int, width: int = 1200, window_id: str = "window") -> Json:
    return {
        "kind": "window",
        "id": window_id,
        "name": "Window",
        "wall_index": wall,
        "offset_mm": offset,
        "width_mm": width,
        "height_mm": 1200,
        "sill_height_mm": 900,
    }


def access(faces: list[str], depth: int) -> Json:
    return {"faces": faces, "depth_mm": depth}


SIZES: dict[str, tuple[str, int, int, int, list[Json]]] = {
    "double_bed": ("bed", 1400, 2000, 500, [access(["left", "right"], 600)]),
    "single_bed": ("bed", 900, 2000, 500, [access(["left", "right"], 600)]),
    "wardrobe": ("wardrobe", 1200, 600, 2100, [access(["front"], 600)]),
    "desk": ("desk", 1400, 700, 750, [access(["front"], 700)]),
    "chair": ("chair", 550, 550, 950, []),
    "sofa": ("sofa", 1700, 900, 850, [access(["front"], 400)]),
    "table": ("table", 1200, 800, 750, []),
    "bookcase": ("storage", 800, 300, 1800, [access(["front"], 500)]),
    "nightstand": ("storage", 450, 400, 500, []),
    "rug": ("rug", 1600, 2300, 10, []),
}


def item(
    item_id: str,
    size: str,
    *,
    x: float = 500,
    y: float = 500,
    rotation: int = 0,
    locked: bool = False,
    height: int | None = None,
    **override: Any,
) -> Json:
    kind, width, depth, tall, needs = SIZES[size]
    data = {
        "id": item_id,
        "name": item_id.replace("_", " ").capitalize(),
        "kind": kind,
        "width_mm": width,
        "depth_mm": depth,
        "height_mm": height or tall,
        "elevation_mm": 0,
        "x_mm": x,
        "y_mm": y,
        "rotation_deg": rotation,
        "dimension_source": "user_confirmed",
        "access": needs,
        "locked": locked,
    }
    return data | override


def obstacle(
    obstacle_id: str,
    x: float,
    y: float,
    width: int,
    depth: int,
    height: int = 600,
    kind: str = "radiator",
) -> Json:
    return {
        "id": obstacle_id,
        "name": obstacle_id.capitalize(),
        "kind": kind,
        "width_mm": width,
        "depth_mm": depth,
        "height_mm": height,
        "elevation_mm": 0,
        "x_mm": x,
        "y_mm": y,
        "rotation_deg": 0,
    }


def rect(w: int, d: int) -> list[Json]:
    return [{"x_mm": x, "y_mm": y} for x, y in ((0, 0), (w, 0), (w, d), (0, d))]


def l_shape(w: int, d: int, cut_w: int, cut_d: int) -> list[Json]:
    """Rectangle with the bottom-right corner cut away."""
    points = ((0, 0), (w, 0), (w, d - cut_d), (w - cut_w, d - cut_d), (w - cut_w, d), (0, d))
    return [{"x_mm": x, "y_mm": y} for x, y in points]


def scene(
    vertices: list[Json],
    items: list[Json],
    *,
    openings: list[Json] | None = None,
    obstacles: list[Json] | None = None,
    ceiling: int = 2600,
    walkway: int | None = 600,
) -> SceneDocument:
    return SceneDocument.model_validate(
        {
            "schema_version": 3,
            "display_unit": "cm",
            "room": {
                "vertices": vertices,
                "ceiling_height_mm": ceiling,
                "openings": openings or [],
                "features_confirmed": True,
            },
            "items": items,
            "obstacles": obstacles or [],
            "rules": {"walkway_width_mm": walkway, "fit_margin_mm": 10, "window_clearance_mm": 100},
        }
    )


@dataclass(frozen=True)
class Room:
    name: str
    scene: SceneDocument
    kind: str  # "feasible", "crowded", "unproven" (impossible, but not provably) or "impossible"


ROOMS = [
    Room(
        "bedroom",
        scene(
            rect(4000, 3000),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 3000)],
        ),
        "feasible",
    ),
    Room(
        "small bedroom",
        scene(
            rect(3500, 3000),
            [
                item("bed", "single_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 2500)],
        ),
        "feasible",
    ),
    Room(
        "studio",
        scene(
            rect(5500, 4000),
            [
                item("bed", "double_bed"),
                item("sofa", "sofa"),
                item("table", "table"),
                item("chair_1", "chair"),
                item("chair_2", "chair"),
                item("wardrobe", "wardrobe"),
            ],
            openings=[door(2, 4500), window(0, 2000)],
        ),
        "feasible",
    ),
    Room(
        "office",
        scene(
            rect(3000, 2500),
            [
                item("desk", "desk"),
                item("chair", "chair"),
                item("shelf_1", "bookcase"),
                item("shelf_2", "bookcase"),
            ],
            openings=[door(2, 2000)],
        ),
        "feasible",
    ),
    Room(
        "living room",
        scene(
            rect(5000, 4000),
            [
                item("sofa", "sofa"),
                item("table", "table"),
                item("shelf", "bookcase"),
                item("chair_1", "chair"),
                item("chair_2", "chair"),
            ],
            openings=[door(3, 3000), window(0, 1800, 1600)],
        ),
        "feasible",
    ),
    Room(
        "L-shaped bedroom",
        scene(
            l_shape(5000, 4000, 2000, 1500),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(5, 500)],
        ),
        "feasible",
    ),
    Room(
        "box room",
        scene(
            rect(3000, 2700),
            [
                item("bed", "single_bed"),
                item("nightstand", "nightstand"),
                item("wardrobe", "wardrobe"),
            ],
            openings=[door(2, 2000)],
        ),
        "feasible",
    ),
    Room(
        "bedroom with radiator",
        scene(
            rect(4000, 3200),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe"), item("desk", "desk")],
            openings=[door(2, 3000), window(0, 1400)],
            obstacles=[obstacle("radiator", 2000, 50, 1000, 100)],
        ),
        "feasible",
    ),
    Room(
        "locked wardrobe",
        scene(
            rect(4000, 3000),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe", x=600, y=300, locked=True),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 3000)],
        ),
        "feasible",
    ),
    Room(
        "rug stays",
        scene(
            rect(4500, 3500),
            [item("rug", "rug", x=2250, y=1750), item("bed", "double_bed"), item("desk", "desk")],
            openings=[door(2, 3500)],
        ),
        "feasible",
    ),
    Room(
        "kids room",
        scene(
            rect(3600, 3600),
            [
                item("bed_1", "single_bed"),
                item("bed_2", "single_bed"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 2700)],
        ),
        "feasible",
    ),
    Room(
        "guest room",
        scene(
            rect(4000, 3500),
            [
                item("bed", "double_bed"),
                item("stand_1", "nightstand"),
                item("stand_2", "nightstand"),
                item("wardrobe", "wardrobe"),
            ],
            openings=[door(2, 3100)],
        ),
        "feasible",
    ),
    Room(
        "long room",
        scene(
            rect(6000, 2600),
            [
                item("sofa", "sofa"),
                item("table", "table"),
                item("shelf", "bookcase"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(0, 200)],
        ),
        "feasible",
    ),
    Room(
        "sliding door",
        scene(
            rect(4000, 3000),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe"), item("desk", "desk")],
            openings=[door(2, 2000, kind="sliding", hinge="far")],
        ),
        "feasible",
    ),
    Room(
        "two doors",
        scene(
            rect(4500, 3500),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 3500), door(3, 200, door_id="door_2")],
        ),
        "feasible",
    ),
    Room(
        "walkway off",
        scene(
            rect(3800, 3000),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe"), item("desk", "desk")],
            openings=[door(2, 2800)],
            walkway=None,
        ),
        "feasible",
    ),
    Room(
        "no door yet",
        scene(rect(4000, 3000), [item("bed", "double_bed"), item("wardrobe", "wardrobe")]),
        "feasible",
    ),
    Room(
        "tall ceiling shelf",
        scene(
            rect(3500, 3000),
            [item("desk", "desk"), item("chair", "chair"), item("shelf", "bookcase", height=2400)],
            openings=[door(2, 2500)],
            ceiling=2500,
        ),
        "feasible",
    ),
    Room(
        "tight bedroom",
        scene(
            rect(3000, 3000),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
            ],
            openings=[door(2, 2100)],
        ),
        "crowded",
    ),
    Room(
        "tight guest room",
        scene(
            rect(3200, 2800),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe"), item("stand", "nightstand")],
            openings=[door(2, 2300)],
        ),
        "crowded",
    ),
    Room(
        "crowded bedroom",
        scene(
            rect(3300, 3100),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
                item("shelf", "bookcase"),
                item("stand_1", "nightstand"),
                item("stand_2", "nightstand"),
            ],
            openings=[door(2, 2400), window(0, 1000)],
        ),
        "crowded",
    ),
    Room(
        "crowded studio",
        scene(
            rect(4600, 3600),
            [
                item("bed", "double_bed"),
                item("sofa", "sofa"),
                item("table", "table"),
                item("chair_1", "chair"),
                item("chair_2", "chair"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair_3", "chair"),
                item("shelf", "bookcase"),
            ],
            openings=[door(2, 3700), window(0, 1500)],
        ),
        "crowded",
    ),
    Room(
        "packed office",
        scene(
            rect(2700, 2400),
            [
                item("desk", "desk"),
                item("chair", "chair"),
                item("shelf_1", "bookcase"),
                item("shelf_2", "bookcase"),
                item("wardrobe", "wardrobe"),
            ],
            openings=[door(2, 1800)],
        ),
        "crowded",
    ),
    Room(
        "crowded L-room",
        scene(
            l_shape(4200, 3800, 1600, 1400),
            [
                item("bed", "double_bed"),
                item("wardrobe", "wardrobe"),
                item("desk", "desk"),
                item("chair", "chair"),
                item("shelf", "bookcase"),
                item("stand", "nightstand"),
            ],
            openings=[door(5, 300), window(0, 1500)],
        ),
        "crowded",
    ),
    Room(
        "bed blocks the room",
        scene(
            rect(2100, 2600),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe")],
            openings=[door(2, 1200)],
        ),
        "crowded",
    ),
    # The bed spans the room, so either side leaves at most 1100 mm: too little
    # for the 1200 mm wardrobe, or for its depth plus the space in front. No
    # simple proof shows this, so the generator must say "none found", not
    # "impossible".
    Room(
        "wardrobe never fits",
        scene(rect(2000, 2000), [item("bed", "single_bed"), item("wardrobe", "wardrobe")]),
        "unproven",
    ),
    Room("bed wider than room", scene(rect(3000, 1300), [item("bed", "double_bed")]), "impossible"),
    Room(
        "wardrobe above ceiling",
        scene(rect(3000, 3000), [item("wardrobe", "wardrobe", height=2700)], ceiling=2600),
        "impossible",
    ),
    Room(
        "not enough floor",
        scene(
            rect(2000, 2000),
            [item("bed", "double_bed"), item("wardrobe", "wardrobe"), item("desk", "desk")],
        ),
        "impossible",
    ),
    Room(
        "locked items collide",
        scene(
            rect(4000, 3000),
            [
                item("bed", "double_bed", x=1000, y=1000, locked=True),
                item("wardrobe", "wardrobe", x=1000, y=1000, locked=True),
                item("desk", "desk"),
            ],
        ),
        "impossible",
    ),
]
