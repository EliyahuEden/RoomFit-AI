"""Free space the user asked for beside an item."""

import math
from dataclasses import dataclass

from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from roomfit.geometry.models import AccessRequirement, Face, FurnitureItem
from roomfit.geometry.report import IssueCode, Severity, ValidationIssue
from roomfit.geometry.shapes import (
    AREA_TOLERANCE_MM2,
    Solid,
    face_rectangle,
    polygons,
    regions,
    shares_area,
)

_PHRASES = {
    Face.FRONT: "in front",
    Face.BACK: "behind",
    Face.LEFT: "on its left side",
    Face.RIGHT: "on its right side",
}


@dataclass(frozen=True)
class FaceResult:
    face: Face
    free_mm: int  # clear depth available, capped at the requested depth
    blocked: BaseGeometry
    blockers: list[Solid]

    def is_clear(self, requirement: AccessRequirement) -> bool:
        return self.free_mm >= requirement.depth_mm


@dataclass(frozen=True)
class RequirementResult:
    item: FurnitureItem
    requirement: AccessRequirement
    faces: list[FaceResult]

    @property
    def clear_faces(self) -> list[Face]:
        return [f.face for f in self.faces if f.is_clear(self.requirement)]


def check_face(
    item: FurnitureItem, face: Face, depth: int, solids: list[Solid], room: Polygon
) -> FaceResult:
    zone, centre, outward = face_rectangle(item, face, depth)
    blockers = [
        s for s in solids if s.id != item.id and s.blocks_person() and shares_area(zone, s.shape)
    ]
    parts = [zone.intersection(s.shape) for s in blockers]
    outside = zone.difference(room)
    if outside.area > AREA_TOLERANCE_MM2:
        parts.append(outside)
    blocked = unary_union(parts)
    free = depth
    for part in polygons(blocked):
        # The nearest intrusion, measured straight out from the face. A linear
        # measure over a polygon is smallest at one of its corners.
        nearest = min(
            (x - centre[0]) * outward[0] + (y - centre[1]) * outward[1]
            for x, y in part.exterior.coords
        )
        free = min(free, max(0, math.floor(nearest + 1e-6)))
    return FaceResult(face=face, free_mm=free, blocked=blocked, blockers=blockers)


def evaluate(
    items: list[FurnitureItem], solids: list[Solid], room: Polygon
) -> list[RequirementResult]:
    return [
        RequirementResult(
            item=item,
            requirement=requirement,
            faces=[
                check_face(item, face, requirement.depth_mm, solids, room)
                for face in requirement.faces
            ],
        )
        for item in sorted(items, key=lambda i: i.id)
        for requirement in item.access
    ]


def _where(faces: list[Face]) -> str:
    if len(faces) == 1:
        return _PHRASES[faces[0]]
    if set(faces) == {Face.LEFT, Face.RIGHT}:
        return "on its left or right side"
    return "on one of these sides: " + ", ".join(f.value for f in faces)


def access_issues(results: list[RequirementResult]) -> list[ValidationIssue]:
    issues = []
    for result in results:
        if result.clear_faces:
            continue
        best = max(result.faces, key=lambda f: f.free_mm)
        names = ", ".join(sorted(b.name for b in best.blockers)) or "a wall"
        issues.append(
            ValidationIssue(
                code=IssueCode.ACCESS_BLOCKED,
                severity=Severity.ERROR,
                item_ids=[result.item.id, *(b.id for b in best.blockers if not b.fixed)],
                obstacle_ids=[b.id for b in best.blockers if b.fixed],
                regions=regions(best.blocked),
                measured_mm=best.free_mm,
                message=(
                    f"{result.item.name} needs {result.requirement.depth_mm} mm clear "
                    f"{_where(result.requirement.faces)}. Only {best.free_mm} mm is free "
                    f"(limited by {names})."
                ),
            )
        )
    return issues
