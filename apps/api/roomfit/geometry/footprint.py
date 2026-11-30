"""Item footprints.

The web client has a drawing-only copy of this function; both are tested against
contracts/footprint-cases.json.
"""

import math

from roomfit.geometry.models import FurnitureItem, Obstacle

Corner = tuple[float, float]

_EXACT = {0: (1.0, 0.0), 90: (0.0, 1.0), 180: (-1.0, 0.0), 270: (0.0, -1.0)}


def cos_sin(rotation_deg: int) -> tuple[float, float]:
    """Exact for right angles, so axis-aligned contact has no floating-point noise."""
    exact = _EXACT.get(rotation_deg % 360)
    if exact:
        return exact
    radians = math.radians(rotation_deg)
    return math.cos(radians), math.sin(radians)


def footprint(item: FurnitureItem | Obstacle) -> list[Corner]:
    """Corners in local order (-w,-d), (+w,-d), (+w,+d), (-w,+d), in plan coordinates."""
    cos, sin = cos_sin(item.rotation_deg)
    half_w, half_d = item.width_mm / 2, item.depth_mm / 2
    local = ((-half_w, -half_d), (half_w, -half_d), (half_w, half_d), (-half_w, half_d))
    return [(item.x_mm + x * cos - y * sin, item.y_mm + x * sin + y * cos) for x, y in local]
