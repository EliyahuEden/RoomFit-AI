"""Walls, ceiling and physical overlap."""

from itertools import combinations

from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from roomfit.geometry.report import IssueCode, Severity, ValidationIssue
from roomfit.geometry.shapes import (
    AREA_TOLERANCE_MM2,
    Solid,
    bounds_overlap,
    penetration_depth,
    regions,
    ring,
    whole_mm,
)


def _subject(solid: Solid) -> dict[str, list[str]]:
    return {"obstacle_ids": [solid.id]} if solid.fixed else {"item_ids": [solid.id]}


def room_boundary(solids: list[Solid], room: Polygon) -> list[ValidationIssue]:
    issues = []
    for solid in solids:
        outside = solid.shape.difference(room)
        if outside.area <= AREA_TOLERANCE_MM2:
            continue
        areas = regions(outside)
        farthest = max(room.distance(ShapelyPoint(p.x_mm, p.y_mm)) for a in areas for p in a)
        distance = whole_mm(farthest)
        issues.append(
            ValidationIssue(
                code=IssueCode.OUT_OF_ROOM,
                severity=Severity.ERROR,
                regions=areas,
                measured_mm=distance,
                message=f"{solid.name} extends about {distance} mm outside the room.",
                **_subject(solid),
            )
        )
    return issues


def ceiling_height(solids: list[Solid], ceiling_mm: int) -> list[ValidationIssue]:
    issues = []
    for solid in solids:
        excess = solid.top - ceiling_mm
        if excess > 0:
            issues.append(
                ValidationIssue(
                    code=IssueCode.EXCEEDS_CEILING,
                    severity=Severity.ERROR,
                    regions=[ring(solid.corners)],
                    measured_mm=excess,
                    message=f"The top of {solid.name} is {excess} mm above the ceiling.",
                    **_subject(solid),
                )
            )
    return issues


def overlaps(solids: list[Solid]) -> list[ValidationIssue]:
    issues = []
    # Sorting by id makes pair order, and therefore the report, independent of list order.
    for a, b in combinations(sorted(solids, key=lambda s: s.id), 2):
        # Two fixed obstacles are facts about the room, not a layout problem.
        if (a.fixed and b.fixed) or a.is_rug or b.is_rug:
            continue
        if not a.occupies(b.bottom, b.top) or not bounds_overlap(a.shape, b.shape):
            continue
        shared = a.shape.intersection(b.shape)
        if shared.area <= AREA_TOLERANCE_MM2:
            continue
        depth = whole_mm(penetration_depth(a.corners, b.corners))
        fixed = [s for s in (a, b) if s.fixed]
        issues.append(
            ValidationIssue(
                code=IssueCode.OBSTACLE_OVERLAP if fixed else IssueCode.ITEM_OVERLAP,
                severity=Severity.ERROR,
                item_ids=[s.id for s in (a, b) if not s.fixed],
                obstacle_ids=[s.id for s in fixed],
                regions=regions(shared),
                measured_mm=depth,
                message=f"{a.name} and {b.name} overlap by about {depth} mm.",
            )
        )
    return issues
