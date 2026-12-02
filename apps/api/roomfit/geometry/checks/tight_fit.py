"""Fits that leave less spare room than tape-measure accuracy.

A small gap next to open space is harmless: things can simply touch. What matters
is the TOTAL spare room along an axis between immovable boundaries (walls and
fixed obstacles), counting furniture in between as able to slide. That is the
margin for error in the measurements.

Only right-angle rotations are evaluated. A wall at an angle in the way makes the
spare room unknown rather than guessed, so no warning is given for it.
"""

import math

from roomfit.geometry.footprint import Corner
from roomfit.geometry.models import SceneDocument
from roomfit.geometry.report import IssueCode, Severity, ValidationIssue
from roomfit.geometry.shapes import Solid, ring

Box = tuple[float, float, float, float]  # min x, min y, max x, max y
CONTACT_MM = 1e-6


def _box(corners: list[Corner]) -> Box:
    xs, ys = [x for x, _ in corners], [y for _, y in corners]
    return min(xs), min(ys), max(xs), max(ys)


def tight_fit_issues(
    scene: SceneDocument, solids: list[Solid], skip: set[str]
) -> list[ValidationIssue]:
    margin = scene.rules.fit_margin_mm
    if margin == 0:
        return []
    vertices = [(v.x_mm, v.y_mm) for v in scene.room.vertices]
    walls = list(zip(vertices, vertices[1:] + vertices[:1], strict=True))
    boxes = {s.id: _box(s.corners) for s in solids}
    memo: dict[tuple[str, int, int], float | None] = {}

    def free(solid: Solid, axis: int, direction: int) -> float | None:
        """How far `solid` could move along an axis, pushing furniture ahead of it.

        None when it cannot be known (a tilted neighbour is in the way).
        """
        key = (solid.id, axis, direction)
        if key in memo:
            return memo[key]
        box = boxes[solid.id]
        cross = 1 - axis
        edge = box[axis + 2] if direction > 0 else box[axis]

        def in_path(low: float, high: float) -> bool:
            return low < box[cross + 2] - CONTACT_MM and box[cross] + CONTACT_MM < high

        best = math.inf
        unknown_at = math.inf
        for a, b in walls:
            if not in_path(*sorted((a[cross], b[cross]))):
                continue
            if a[axis] == b[axis]:
                gap = (a[axis] - edge) * direction
                if gap >= -CONTACT_MM:
                    best = min(best, max(0.0, gap))
            elif a[cross] != b[cross]:
                # Slanted: the nearest point of it inside the path, roughly.
                gap = min((a[axis] - edge) * direction, (b[axis] - edge) * direction)
                if max((a[axis] - edge) * direction, (b[axis] - edge) * direction) >= -CONTACT_MM:
                    unknown_at = min(unknown_at, max(0.0, gap))
        for other in solids:
            if other.id == solid.id or other.is_rug or not solid.occupies(other.bottom, other.top):
                continue
            target = boxes[other.id]
            if not in_path(target[cross], target[cross + 2]):
                continue
            facing = target[axis] if direction > 0 else target[axis + 2]
            gap = (facing - edge) * direction
            if gap < -CONTACT_MM:
                continue
            gap = max(0.0, gap)
            if other.source.rotation_deg % 90:
                unknown_at = min(unknown_at, gap)
            elif other.fixed:
                best = min(best, gap)
            else:
                beyond = free(other, axis, direction)
                if beyond is None:
                    unknown_at = min(unknown_at, gap)
                else:
                    best = min(best, gap + beyond)
        memo[key] = None if unknown_at < best else best
        return memo[key]

    issues = []
    for solid in sorted(solids, key=lambda s: s.id):
        if solid.fixed or solid.is_rug or solid.id in skip or solid.source.rotation_deg % 90:
            continue
        spare = []
        for axis in (0, 1):
            before, after = free(solid, axis, -1), free(solid, axis, 1)
            if before is not None and after is not None:
                spare.append((before + after, axis))
        if not spare:
            continue
        total, axis = min(spare)
        if total < margin:
            amount = math.floor(total + CONTACT_MM)
            direction = "side to side" if axis == 0 else "top to bottom on the plan"
            issues.append(
                ValidationIssue(
                    code=IssueCode.TIGHT_FIT,
                    severity=Severity.WARNING,
                    item_ids=[solid.id],
                    regions=[ring(solid.corners)],
                    measured_mm=amount,
                    message=(
                        f"{solid.name} has only {amount} mm of spare room {direction}. "
                        "Measure again before relying on it."
                    ),
                )
            )
    return issues
