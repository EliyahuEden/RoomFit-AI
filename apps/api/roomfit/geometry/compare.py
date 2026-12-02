"""How close an estimated room is to the measured one, shape and looks scored apart.

Used to check photo-to-room methods against rooms that were photographed and
then measured by tape (docs/10). Nothing here claims an accuracy by itself.
"""

import math
from dataclasses import dataclass, field

from shapely import affinity
from shapely.geometry import Polygon

from roomfit.geometry.models import Door, Room, Window, wall_length

ROTATION_STEP_DEG = 1


@dataclass(frozen=True)
class OpeningError:
    name: str
    error_mm: float


@dataclass(frozen=True)
class ShapeScore:
    # Positive when the estimate is larger.
    area_error_pct: float
    # Overlap of the two outlines after the best alignment: 1 is identical.
    iou: float
    # Per measured wall, when both rooms have the same number of corners.
    wall_errors_mm: list[float] | None
    mean_wall_error_mm: float | None
    ceiling_error_mm: int
    opening_errors: list[OpeningError] = field(default_factory=list)
    # Measured openings with no estimate of the same kind on the matching wall.
    missed_openings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class AppearanceScore:
    # CIE76 colour difference: under about 2.3 is hard to see, over 10 is obvious.
    walls_delta_e: float | None
    floor_delta_e: float | None


@dataclass(frozen=True)
class RoomComparison:
    shape: ShapeScore
    appearance: AppearanceScore


def compare_rooms(estimate: Room, measured: Room) -> RoomComparison:
    return RoomComparison(_shape(estimate, measured), _appearance(estimate, measured))


def _outline(room: Room) -> list[tuple[int, int]]:
    return [(v.x_mm, v.y_mm) for v in room.vertices]


def _lengths(points: list[tuple[int, int]]) -> list[float]:
    return [wall_length(points[i], points[(i + 1) % len(points)]) for i in range(len(points))]


def best_iou(a: Polygon, b: Polygon) -> float:
    """The largest overlap over turns and a mirror, with centres matched."""
    centre_a, centre_b = a.centroid, b.centroid
    a0 = affinity.translate(a, -centre_a.x, -centre_a.y)
    b0 = affinity.translate(b, -centre_b.x, -centre_b.y)
    best = 0.0
    for shape in (a0, affinity.scale(a0, xfact=-1, origin=(0, 0))):
        for angle in range(0, 360, ROTATION_STEP_DEG):
            turned = affinity.rotate(shape, angle, origin=(0, 0))
            union = turned.union(b0).area
            if union > 0:
                best = max(best, turned.intersection(b0).area / union)
    return best


def _wall_match(est: list[float], meas: list[float]) -> tuple[int, bool, list[float]] | None:
    """Which estimated wall matches each measured one: (shift, reversed, errors)."""
    n = len(meas)
    if len(est) != n:
        return None
    best: tuple[int, bool, list[float]] | None = None
    for reverse in (False, True):
        for shift in range(n):
            errors = [abs(est[_mapped(i, shift, reverse, n)] - meas[i]) for i in range(n)]
            if best is None or sum(errors) < sum(best[2]):
                best = (shift, reverse, errors)
    return best


def _mapped(i: int, shift: int, reverse: bool, n: int) -> int:
    """The estimated wall that matches measured wall i."""
    return (shift - i - 1) % n if reverse else (i + shift) % n


def _shape(estimate: Room, measured: Room) -> ShapeScore:
    est_pts, meas_pts = _outline(estimate), _outline(measured)
    est_poly, meas_poly = Polygon(est_pts), Polygon(meas_pts)
    area_error = (est_poly.area - meas_poly.area) / meas_poly.area * 100
    est_len, meas_len = _lengths(est_pts), _lengths(meas_pts)
    match = _wall_match(est_len, meas_len)

    opening_errors: list[OpeningError] = []
    missed: list[str] = []
    if match is not None:
        shift, reverse, _ = match
        n = len(meas_pts)
        for opening in measured.openings:
            wall = _mapped(opening.wall_index, shift, reverse, n)
            centre_meas = opening.offset_mm + opening.width_mm / 2
            candidates = [
                o for o in estimate.openings if o.kind == opening.kind and o.wall_index == wall
            ]
            if not candidates:
                missed.append(opening.name)
                continue
            centres = [_centre(o, est_len[wall], reverse) for o in candidates]
            error = min(abs(c - centre_meas) for c in centres)
            opening_errors.append(OpeningError(opening.name, round(error, 1)))
    else:
        missed = [o.name for o in measured.openings]

    errors = [round(e, 1) for e in match[2]] if match else None
    return ShapeScore(
        area_error_pct=round(area_error, 2),
        iou=round(best_iou(est_poly, meas_poly), 4),
        wall_errors_mm=errors,
        mean_wall_error_mm=round(sum(errors) / len(errors), 1) if errors else None,
        ceiling_error_mm=estimate.ceiling_height_mm - measured.ceiling_height_mm,
        opening_errors=opening_errors,
        missed_openings=missed,
    )


def _centre(opening: Door | Window, length: float, reverse: bool) -> float:
    centre = opening.offset_mm + opening.width_mm / 2
    return length - centre if reverse else centre


def _appearance(estimate: Room, measured: Room) -> AppearanceScore:
    def colour(room: Room, part: str) -> str | None:
        look = room.look
        surface = getattr(look, part) if look else None
        return surface.color if surface else None

    def delta(part: str) -> float | None:
        a, b = colour(estimate, part), colour(measured, part)
        return round(delta_e76(a, b), 2) if a and b else None

    return AppearanceScore(delta("walls"), delta("floor"))


def delta_e76(a: str, b: str) -> float:
    la, lb = _lab(a), _lab(b)
    return math.dist(la, lb)


def _lab(hex_colour: str) -> tuple[float, float, float]:
    rgb = [int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    x = (0.4124 * lin[0] + 0.3576 * lin[1] + 0.1805 * lin[2]) / 0.95047
    y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    z = (0.0193 * lin[0] + 0.1192 * lin[1] + 0.9505 * lin[2]) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 216 / 24389 else (24389 / 27 * t + 16) / 116

    fx, fy, fz = f(x), f(y), f(z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)
