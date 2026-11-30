"""Door movement: hinged swing and surface sliding doors. Also windows."""

import math

from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry

from roomfit.geometry.models import Door, DoorType, SwingDirection, WallEnd, Window
from roomfit.geometry.report import IssueCode, Severity, ValidationIssue
from roomfit.geometry.shapes import (
    AREA_TOLERANCE_MM2,
    Solid,
    WallFrame,
    hinge_distance,
    opening_span,
    regions,
    shares_area,
)

# The arc is drawn with chords this far apart. Chords sit inside the true arc by
# less than 0.15 mm on a 1 m leaf, so a 1 mm intrusion is always found.
ARC_STEP_DEG = 2


def swing_sector(frame: WallFrame, door: Door, angle_deg: float) -> Polygon:
    """Floor area the leaf sweeps while opening from closed to `angle_deg`."""
    hinge = frame.point(hinge_distance(door))
    direction = 1 if door.hinge is WallEnd.NEAR else -1
    closed = (frame.along[0] * direction, frame.along[1] * direction)
    steps = max(1, math.ceil(angle_deg / ARC_STEP_DEG))
    arc = []
    for step in range(steps + 1):
        radians = math.radians(angle_deg * step / steps)
        cos, sin = math.cos(radians), math.sin(radians)
        arc.append(
            (
                hinge[0] + door.width_mm * (closed[0] * cos + frame.inward[0] * sin),
                hinge[1] + door.width_mm * (closed[1] * cos + frame.inward[1] * sin),
            )
        )
    return Polygon([hinge, *arc])


def sliding_zone(frame: WallFrame, door: Door) -> Polygon | None:
    """Strip of wall a surface-mounted sliding leaf moves along."""
    if door.track_depth_mm == 0:
        return None
    start, end = opening_span(door)
    if door.hinge is WallEnd.NEAR:
        return frame.strip(start - door.width_mm, start, door.track_depth_mm)
    return frame.strip(end, end + door.width_mm, door.track_depth_mm)


def _reach_angle(frame: WallFrame, door: Door, blocker: BaseGeometry) -> int:
    """Largest whole angle the door opens to without entering `blocker`."""
    low, high = 0, door.open_angle_deg
    while low < high:
        middle = (low + high + 1) // 2
        if swing_sector(frame, door, middle).intersection(blocker).area > AREA_TOLERANCE_MM2:
            high = middle - 1
        else:
            low = middle
    return low


def door_movement(
    door: Door, frame: WallFrame, solids: list[Solid], room: Polygon
) -> list[ValidationIssue]:
    in_the_way = [s for s in solids if not s.is_rug and s.occupies(0, door.height_mm)]

    if door.door_type is DoorType.HINGED and door.swing is SwingDirection.INWARD:
        sector = swing_sector(frame, door, door.open_angle_deg)
        issues = []
        for solid in in_the_way:
            if not shares_area(sector, solid.shape):
                continue
            angle = _reach_angle(frame, door, solid.shape)
            issues.append(
                _blocked(
                    door,
                    sector.intersection(solid.shape),
                    f"{solid.name} stops {door.name} at about {angle}° of {door.open_angle_deg}°.",
                    solid=solid,
                    angle=angle,
                )
            )
        outside = sector.difference(room)
        if outside.area > AREA_TOLERANCE_MM2:
            angle = _reach_angle(frame, door, swing_sector(frame, door, 180).difference(room))
            issues.append(
                _blocked(
                    door,
                    outside,
                    f"A wall stops {door.name} at about {angle}° of {door.open_angle_deg}°.",
                    angle=angle,
                )
            )
        return issues

    if door.door_type is DoorType.SLIDING:
        zone = sliding_zone(frame, door)
        if zone is None:
            return []
        return [
            _blocked(
                door,
                zone.intersection(solid.shape),
                f"{solid.name} is where {door.name} slides to.",
                solid=solid,
            )
            for solid in in_the_way
            if shares_area(zone, solid.shape)
        ]

    return []  # outward-opening and open doorways sweep nothing inside the room


def _blocked(
    door: Door,
    area: BaseGeometry,
    message: str,
    solid: Solid | None = None,
    angle: int | None = None,
) -> ValidationIssue:
    return ValidationIssue(
        code=IssueCode.DOOR_SWING_BLOCKED,
        severity=Severity.ERROR,
        item_ids=[solid.id] if solid and not solid.fixed else [],
        obstacle_ids=[solid.id] if solid and solid.fixed else [],
        opening_ids=[door.id],
        regions=regions(area),
        measured_deg=angle,
        message=message,
    )


def window_obstruction(
    window: Window, frame: WallFrame, solids: list[Solid], clearance_mm: int
) -> list[ValidationIssue]:
    """Advisory: furniture standing in front of a window above its sill."""
    if clearance_mm == 0:
        return []
    zone = frame.strip(*opening_span(window), clearance_mm)
    top = window.sill_height_mm + window.height_mm
    return [
        ValidationIssue(
            code=IssueCode.OPENING_OBSTRUCTED,
            severity=Severity.WARNING,
            item_ids=[solid.id],
            opening_ids=[window.id],
            regions=regions(zone.intersection(solid.shape)),
            message=f"{solid.name} stands in front of {window.name}.",
        )
        for solid in solids
        # A radiator under a window is normal, so fixed obstacles are not reported.
        if not solid.fixed
        and not solid.is_rug
        and solid.occupies(window.sill_height_mm, top)
        and shares_area(zone, solid.shape)
    ]
