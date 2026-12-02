"""Deterministic spatial validation. Pure: no I/O, no framework, no randomness."""

from roomfit.geometry.checks import basic, doors, walkway
from roomfit.geometry.checks.access import access_issues, evaluate
from roomfit.geometry.checks.tight_fit import tight_fit_issues
from roomfit.geometry.models import (
    DimensionSource,
    Door,
    FurnitureItem,
    Obstacle,
    SceneDocument,
    Window,
)
from roomfit.geometry.report import (
    Check,
    FitStatus,
    IssueCode,
    Severity,
    SkippedCheck,
    ValidationIssue,
    ValidationReport,
)
from roomfit.geometry.shapes import AREA_TOLERANCE_MM2, make_solid, room_polygon, wall_frame

__all__ = ["AREA_TOLERANCE_MM2", "ENGINE_VERSION", "validate_scene"]

ENGINE_VERSION = "0.4.0"

# Warnings that mean the result cannot yet be relied on. Others are advice.
UNVERIFYING_WARNINGS = {
    IssueCode.DIMENSIONS_UNCONFIRMED,
    IssueCode.ROOM_SIZE_ESTIMATED,
    IssueCode.TIGHT_FIT,
}


def validate_scene(scene: SceneDocument) -> ValidationReport:
    room = room_polygon(scene)
    sources: list[FurnitureItem | Obstacle] = [*scene.items, *scene.obstacles]
    solids = [make_solid(source) for source in sources]
    door_frames = [
        (o, wall_frame(scene, o.wall_index)) for o in scene.room.openings if isinstance(o, Door)
    ]
    skipped: list[SkippedCheck] = []

    physical = [
        *basic.room_boundary(solids, room),
        *basic.ceiling_height(solids, scene.room.ceiling_height_mm),
        *basic.overlaps(solids),
    ]
    issues = list(physical)

    if door_frames:
        for door, frame in door_frames:
            issues += doors.door_movement(door, frame, solids, room)
    else:
        skipped.append(_skip(Check.DOOR_SWING, "No door has been added."))

    requirements = evaluate(scene.items, solids, room)
    issues += access_issues(requirements)

    walkway_width = scene.rules.walkway_width_mm
    if walkway_width is None:
        skipped.append(_skip(Check.WALKWAY_PATH, "The walkway width is turned off."))
    elif not door_frames:
        skipped.append(_skip(Check.WALKWAY_PATH, "Walking routes start at a door; none is added."))
    else:
        issues += walkway.walkway_issues(door_frames, solids, room, walkway_width, requirements)

    for opening in scene.room.openings:
        if isinstance(opening, Window):
            frame = wall_frame(scene, opening.wall_index)
            issues += doors.window_obstruction(
                opening, frame, solids, scene.rules.window_clearance_mm
            )

    if scene.rules.fit_margin_mm == 0:
        skipped.append(_skip(Check.TIGHT_FIT, "The fit margin is turned off."))
    else:
        # An item that already collides has a worse problem than being tight.
        already_wrong = {item_id for issue in physical for item_id in issue.item_ids}
        issues += tight_fit_issues(scene, solids, already_wrong)

    if not scene.room.features_confirmed:
        skipped.append(
            _skip(
                Check.WINDOWS_AND_FIXED_OBSTACLES,
                "You haven't confirmed that every door, window and fixed obstacle is added.",
            )
        )

    if scene.room.size_estimated:
        issues.append(
            ValidationIssue(
                code=IssueCode.ROOM_SIZE_ESTIMATED,
                severity=Severity.WARNING,
                message=(
                    "The room was scaled from one measured wall; the others follow your "
                    "tracing. Measure every wall and the ceiling, then confirm them."
                    if scene.room.geometry_status == "calibrated"
                    else "The room's size is estimated. Measure the walls and ceiling, then "
                    "confirm them."
                ),
            )
        )

    unconfirmed = sorted(
        item.id for item in scene.items if item.dimension_source is DimensionSource.UNCONFIRMED
    )
    if unconfirmed:
        count = len(unconfirmed)
        subject = "1 item has" if count == 1 else f"{count} items have"
        issues.append(
            ValidationIssue(
                code=IssueCode.DIMENSIONS_UNCONFIRMED,
                severity=Severity.WARNING,
                item_ids=unconfirmed,
                message=f"{subject} unconfirmed sizes. Measure and confirm them.",
            )
        )

    issues.sort(
        key=lambda i: (
            i.severity is not Severity.ERROR,
            i.code.value,
            i.item_ids,
            i.obstacle_ids,
            i.opening_ids,
            i.message,
        )
    )
    not_performed = {s.check for s in skipped}
    return ValidationReport(
        engine_version=ENGINE_VERSION,
        status=_status(issues, skipped),
        issues=issues,
        checks_performed=[c for c in Check if c not in not_performed],
        checks_not_performed=skipped,
        access_requirement_count=len(requirements),
    )


def _skip(check: Check, reason: str) -> SkippedCheck:
    return SkippedCheck(check=check, reason=reason)


def _status(issues: list[ValidationIssue], skipped: list[SkippedCheck]) -> FitStatus:
    if any(i.severity is Severity.ERROR for i in issues):
        return FitStatus.INVALID
    # A turned-off fit margin is the user's choice, but it still leaves the
    # measurements' error unexamined.
    if skipped or any(i.code in UNVERIFYING_WARNINGS for i in issues):
        return FitStatus.PARTIALLY_VERIFIED
    return FitStatus.VALID
