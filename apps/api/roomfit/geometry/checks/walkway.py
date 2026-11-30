"""Can someone walk from a door to the space each item needs?

The walker is a disc as wide as the walkway. Shrinking the room by the disc's
radius and growing every obstacle by it leaves exactly the places the disc's
centre can be. Connected regions of that area are the places reachable from each
other.

A gap exactly as wide as the walkway passes; 1 mm narrower does not. The radius
is shortened by 0.5 mm to achieve that.
"""

from itertools import combinations
from typing import Any

from shapely.geometry import Polygon
from shapely.ops import unary_union

from roomfit.geometry.checks.access import RequirementResult, check_face
from roomfit.geometry.models import Door
from roomfit.geometry.report import IssueCode, Severity, ValidationIssue
from roomfit.geometry.shapes import (
    Solid,
    WallFrame,
    face_rectangle,
    opening_span,
    polygons,
    regions,
    shares_area,
)

# Segments per quarter circle; chords are within 0.1 mm of the true arc.
CURVE_SEGMENTS = 32
# How far past touching the wall the walker's centre may be when entering.
ENTRY_DEPTH_MM = 5


def walkable_regions(room: Polygon, solids: list[Solid], width_mm: int) -> list[Polygon]:
    radius = width_mm / 2 - 0.5
    inside = room.buffer(-radius, quad_segs=CURVE_SEGMENTS)
    keep_out = unary_union(
        [s.shape.buffer(radius, quad_segs=CURVE_SEGMENTS) for s in solids if s.blocks_person()]
    )
    return list(polygons(inside.difference(keep_out)))


def _issue(message: str, **fields: Any) -> ValidationIssue:
    return ValidationIssue(
        code=IssueCode.WALKWAY_UNREACHABLE,
        severity=Severity.ERROR,
        message=message,
        **fields,
    )


def walkway_issues(
    doors: list[tuple[Door, WallFrame]],
    solids: list[Solid],
    room: Polygon,
    width_mm: int,
    requirements: list[RequirementResult],
) -> list[ValidationIssue]:
    areas = walkable_regions(room, solids, width_mm)
    radius = width_mm / 2 - 0.5
    issues: list[ValidationIssue] = []
    entries: list[tuple[Door, set[int]]] = []

    for door, frame in sorted(doors, key=lambda pair: pair[0].id):
        if door.width_mm < width_mm:
            issues.append(
                _issue(
                    f"{door.name} is {door.width_mm} mm wide, narrower than your "
                    f"{width_mm} mm walkway.",
                    opening_ids=[door.id],
                    measured_mm=door.width_mm,
                )
            )
            continue
        threshold = frame.strip(*opening_span(door), radius + ENTRY_DEPTH_MM)
        touched = {n for n, area in enumerate(areas) if area.intersection(threshold).area > 1e-6}
        if touched:
            entries.append((door, touched))
            continue
        # Name what stands within walking width of the doorway.
        doorway = frame.strip(*opening_span(door), width_mm)
        near = [s for s in solids if s.blocks_person() and shares_area(doorway, s.shape)]
        issues.append(
            _issue(
                f"There is no {width_mm} mm space to walk in through {door.name}.",
                opening_ids=[door.id],
                item_ids=sorted(s.id for s in near if not s.fixed),
                obstacle_ids=sorted(s.id for s in near if s.fixed),
                regions=regions(doorway),
            )
        )

    for (first, a), (second, b) in combinations(entries, 2):
        if not a & b:
            issues.append(
                _issue(
                    f"No {width_mm} mm route connects {first.name} and {second.name}.",
                    opening_ids=[first.id, second.id],
                )
            )

    reachable = [areas[n] for n in sorted(set().union(*(touched for _, touched in entries)))]
    if not entries:
        return issues  # nothing is reachable; the door issues already say why

    for result in requirements:
        if not result.clear_faces:
            continue  # already reported as blocked access
        targets = []
        for face in result.clear_faces:
            # To use a side, the walker's centre must come within one walkway width
            # of it (or the requested depth if deeper), overlapping its span.
            band = max(result.requirement.depth_mm, width_mm)
            # The walker must also touch the open floor directly in front of that
            # side. Otherwise someone behind a thin partition would count.
            open_floor = check_face(result.item, face, band, solids, room).free_mm
            depth = min(band, open_floor + radius - 1)
            targets.append(face_rectangle(result.item, face, depth, widen=radius / 2)[0])
        if any(area.intersects(target) for area in reachable for target in targets):
            continue
        zone = face_rectangle(result.item, result.clear_faces[0], result.requirement.depth_mm)[0]
        issues.append(
            _issue(
                f"You can't walk from a door to the free side of {result.item.name} "
                f"with {width_mm} mm of width.",
                item_ids=[result.item.id],
                regions=regions(zone),
            )
        )
    return issues
