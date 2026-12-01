from enum import StrEnum

from pydantic import BaseModel, ConfigDict


class _Model(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class FitStatus(StrEnum):
    VALID = "valid"
    PARTIALLY_VERIFIED = "partially_verified"
    INVALID = "invalid"
    UNKNOWN = "unknown"


class Severity(StrEnum):
    ERROR = "error"
    WARNING = "warning"


class IssueCode(StrEnum):
    ITEM_OVERLAP = "item_overlap"
    OBSTACLE_OVERLAP = "obstacle_overlap"
    OUT_OF_ROOM = "out_of_room"
    EXCEEDS_CEILING = "exceeds_ceiling"
    DOOR_SWING_BLOCKED = "door_swing_blocked"
    ACCESS_BLOCKED = "access_blocked"
    WALKWAY_UNREACHABLE = "walkway_unreachable"
    OPENING_OBSTRUCTED = "opening_obstructed"
    TIGHT_FIT = "tight_fit"
    DIMENSIONS_UNCONFIRMED = "dimensions_unconfirmed"
    ROOM_SIZE_ESTIMATED = "room_size_estimated"


class Check(StrEnum):
    ITEM_OVERLAP = "item_overlap"
    ROOM_BOUNDARY = "room_boundary"
    CEILING_HEIGHT = "ceiling_height"
    DOOR_SWING = "door_swing"
    ACCESS_CLEARANCE = "access_clearance"
    WALKWAY_PATH = "walkway_path"
    TIGHT_FIT = "tight_fit"
    WINDOWS_AND_FIXED_OBSTACLES = "windows_and_fixed_obstacles"


class SkippedCheck(_Model):
    check: Check
    reason: str


class RegionPoint(_Model):
    x_mm: float
    y_mm: float


class ValidationIssue(_Model):
    code: IssueCode
    severity: Severity
    # Furniture involved. For access and walking issues the first is the item
    # whose requirement failed.
    item_ids: list[str] = []
    obstacle_ids: list[str] = []
    opening_ids: list[str] = []
    # Polygon outlines in plan coordinates, for highlighting the problem area.
    regions: list[list[RegionPoint]] = []
    # Meaning depends on code: overlap depth, protrusion, height excess, free
    # depth available, or spare room.
    measured_mm: int | None = None
    # Door issues: the angle the door reaches before it hits something.
    measured_deg: int | None = None
    message: str


class ValidationReport(_Model):
    engine_version: str
    status: FitStatus
    issues: list[ValidationIssue]
    checks_performed: list[Check]
    checks_not_performed: list[SkippedCheck]
    access_requirement_count: int
