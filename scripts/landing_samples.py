"""Write the landing page's sample room, with every claim computed by the engine.

Run from the repository root after changing the sample or the engine:

    apps/api/.venv/Scripts/python scripts/landing_samples.py

"As it is" is hand-placed; options A and B come from the layout generator. The
statuses and messages on the page are the engine's own, and
tests/furniture/test_landing_samples.py fails if the file stops matching.
"""

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "apps" / "api"))

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.layout import LayoutOutcome, generate_layouts
from roomfit.proposals.operations import apply_operations

TARGET = ROOT / "apps" / "web" / "src" / "features" / "landing" / "samples.json"


def piece(
    item_id: str,
    name: str,
    kind: str,
    size: tuple[int, int, int],
    at: tuple[float, float, int],
    look: tuple[str, str],
    access: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "id": item_id,
        "name": name,
        "kind": kind,
        "width_mm": size[0],
        "depth_mm": size[1],
        "height_mm": size[2],
        "elevation_mm": 0,
        "x_mm": at[0],
        "y_mm": at[1],
        "rotation_deg": at[2],
        "dimension_source": "user_confirmed",
        "access": access or [],
        "locked": False,
        "appearance": {"family_id": look[0], "finish_id": look[1]},
    }


def before() -> SceneDocument:
    side = [{"faces": ["left", "right"], "depth_mm": 600}]
    front = [{"faces": ["front"], "depth_mm": 600}]
    return SceneDocument.model_validate(
        {
            "schema_version": 3,
            "display_unit": "cm",
            "room": {
                "vertices": [
                    {"x_mm": 0, "y_mm": 0},
                    {"x_mm": 3600, "y_mm": 0},
                    {"x_mm": 3600, "y_mm": 3200},
                    {"x_mm": 0, "y_mm": 3200},
                ],
                "ceiling_height_mm": 2600,
                "openings": [
                    {
                        "kind": "window",
                        "id": "window",
                        "name": "Window",
                        "wall_index": 0,
                        "offset_mm": 1300,
                        "width_mm": 1200,
                        "height_mm": 1300,
                        "sill_height_mm": 900,
                    },
                    {
                        "kind": "door",
                        "id": "door",
                        "name": "Door",
                        "wall_index": 2,
                        "offset_mm": 2700,
                        "width_mm": 800,
                        "height_mm": 2000,
                        "door_type": "hinged",
                        "hinge": "far",
                        "swing": "inward",
                        "open_angle_deg": 90,
                        "track_depth_mm": 0,
                    },
                ],
                "features_confirmed": True,
            },
            "items": [
                piece(
                    "bed",
                    "Bed",
                    "bed",
                    (1450, 2050, 1000),
                    (1000, 1100, 0),
                    ("panel-bed", "oak"),
                    side,
                ),
                piece(
                    "wardrobe",
                    "Wardrobe",
                    "wardrobe",
                    (1000, 600, 2100),
                    (2900, 2700, 0),
                    ("hinged-wardrobe", "white"),
                    front,
                ),
                piece(
                    "desk",
                    "Desk",
                    "desk",
                    (1000, 550, 750),
                    (2950, 275, 0),
                    ("four-leg-desk", "walnut"),
                    [{"faces": ["front"], "depth_mm": 700}],
                ),
                piece(
                    "chair",
                    "Chair",
                    "chair",
                    (650, 650, 1050),
                    (2950, 900, 180),
                    ("office-chair", "slate"),
                ),
                piece("rug", "Rug", "rug", (1200, 1700, 10), (1300, 2300, 90), ("rug", "sand")),
            ],
            "obstacles": [],
            "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100},
        }
    )


def state(state_id: str, label: str, scene: SceneDocument) -> dict[str, Any]:
    report = validate_scene(scene)
    return {
        "id": state_id,
        "label": label,
        "scene": scene.model_dump(mode="json"),
        "status": report.status.value,
        "errors": sum(i.severity.value == "error" for i in report.issues),
        "messages": [i.message for i in report.issues],
        "conflict_ids": sorted(
            {item for i in report.issues if i.severity.value == "error" for item in i.item_ids}
        ),
    }


def main() -> int:
    start = before()
    result = generate_layouts(start, seed=0, count=2)
    if result.outcome is not LayoutOutcome.FOUND or len(result.options) < 2:
        print(f"the generator found {len(result.options)} options: {result.reasons}")
        return 1
    states = [state("before", "As it is", start)]
    for option in result.options[:2]:
        states.append(
            state(
                option.label.lower(),
                f"Option {option.label}",
                apply_operations(start, option.operations),
            )
        )
    TARGET.write_text(
        json.dumps({"states": states}, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    for s in states:
        print(s["label"], s["status"], s["errors"], s["messages"][:2])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
