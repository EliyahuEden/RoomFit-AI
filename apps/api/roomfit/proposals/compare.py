"""What a suggestion changes, and what it fixes or breaks. Pure: no I/O.

Both come from the two scenes and the engine's reports, never from a description
supplied by whoever made the suggestion.
"""

from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from roomfit.geometry import SceneDocument
from roomfit.geometry.models import DimensionSource, FurnitureItem
from roomfit.geometry.report import IssueCode, ValidationIssue, ValidationReport


class ChangeKind(StrEnum):
    ADDED = "added"
    REMOVED = "removed"
    MOVED = "moved"
    RESIZED = "resized"


class Change(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: ChangeKind
    item_id: str
    name: str
    before: FurnitureItem | None
    after: FurnitureItem | None
    # A size the user had confirmed would become unconfirmed.
    loses_confirmation: bool = False


def scene_changes(base: SceneDocument, candidate: SceneDocument) -> list[Change]:
    before = {item.id: item for item in base.items}
    after = {item.id: item for item in candidate.items}
    changes: list[Change] = []
    for item_id in sorted(before.keys() | after.keys()):
        old, new = before.get(item_id), after.get(item_id)
        kinds: list[ChangeKind] = []
        if old is None:
            kinds = [ChangeKind.ADDED]
        elif new is None:
            kinds = [ChangeKind.REMOVED]
        else:
            if (old.x_mm, old.y_mm, old.rotation_deg) != (new.x_mm, new.y_mm, new.rotation_deg):
                kinds.append(ChangeKind.MOVED)
            if (old.width_mm, old.depth_mm, old.height_mm) != (
                new.width_mm,
                new.depth_mm,
                new.height_mm,
            ):
                kinds.append(ChangeKind.RESIZED)
        for kind in kinds:
            present = new or old
            assert present is not None
            changes.append(
                Change(
                    kind=kind,
                    item_id=item_id,
                    name=present.name,
                    before=old,
                    after=new,
                    loses_confirmation=bool(
                        old
                        and new
                        and old.dimension_source is DimensionSource.USER_CONFIRMED
                        and new.dimension_source is DimensionSource.UNCONFIRMED
                    ),
                )
            )
    return changes


# A suggestion that moves this many of the pieces already in the room is a
# rearrangement, not a small change: the person must confirm it knowingly.
DISRUPTIVE_MOVES = 3


def moved_existing(base: SceneDocument, candidate: SceneDocument) -> list[str]:
    """Ids of pieces already in the room that the candidate moves or turns."""
    return [c.item_id for c in scene_changes(base, candidate) if c.kind is ChangeKind.MOVED]


def is_disruptive(base: SceneDocument, candidate: SceneDocument) -> bool:
    return len(moved_existing(base, candidate)) >= DISRUPTIVE_MOVES


# For these, the first item is the subject; the rest merely stand in its way and
# may differ while it is still the same problem.
_SUBJECT_ONLY = {IssueCode.ACCESS_BLOCKED, IssueCode.WALKWAY_UNREACHABLE}


def _key(issue: ValidationIssue) -> tuple[object, ...]:
    if issue.code is IssueCode.DIMENSIONS_UNCONFIRMED:
        return (issue.code,)
    items = issue.item_ids
    obstacles = issue.obstacle_ids
    if issue.code in _SUBJECT_ONLY:
        # A blocked doorway names only blockers, so the door identifies it.
        items = [] if issue.opening_ids else items[:1]
        obstacles = []
    return (issue.code, tuple(items), tuple(obstacles), tuple(issue.opening_ids))


def _only_in(these: list[ValidationIssue], others: list[ValidationIssue]) -> list[ValidationIssue]:
    remaining: dict[tuple[object, ...], int] = {}
    for issue in others:
        remaining[_key(issue)] = remaining.get(_key(issue), 0) + 1
    result = []
    for issue in these:
        if remaining.get(_key(issue), 0):
            remaining[_key(issue)] -= 1
        else:
            result.append(issue)
    return result


def issue_differences(
    base: ValidationReport, candidate: ValidationReport
) -> tuple[list[ValidationIssue], list[ValidationIssue]]:
    """(introduced by the suggestion, resolved by it)."""
    return _only_in(candidate.issues, base.issues), _only_in(base.issues, candidate.issues)
