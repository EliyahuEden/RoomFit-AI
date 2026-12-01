"""A room whose size is a guess is checked, but never called a fit."""

import json
from pathlib import Path

import pytest

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.report import FitStatus, IssueCode, Severity
from roomfit.geometry.upgrade import upgrade_document

GOLDEN = Path(__file__).parents[1] / "fixtures" / "golden"


def scene(name: str, *, estimated: bool) -> SceneDocument:
    document = upgrade_document(json.loads((GOLDEN / f"{name}.json").read_text("utf-8"))["scene"])
    document["room"]["size_estimated"] = estimated
    return SceneDocument.model_validate(document)


def test_a_complete_room_is_a_fit_only_once_measured() -> None:
    measured = validate_scene(scene("valid_complete_bedroom", estimated=False))
    estimated = validate_scene(scene("valid_complete_bedroom", estimated=True))

    assert measured.status is FitStatus.VALID
    assert estimated.status is FitStatus.PARTIALLY_VERIFIED
    [issue] = estimated.issues
    assert (issue.code, issue.severity) == (IssueCode.ROOM_SIZE_ESTIMATED, Severity.WARNING)
    # Every check still ran on the estimated room.
    assert estimated.checks_performed == measured.checks_performed


@pytest.mark.parametrize("name", ["access_blocked_by_bed", "access_blocked_by_obstacle"])
def test_problems_are_still_reported_in_an_estimated_room(name: str) -> None:
    measured = validate_scene(scene(name, estimated=False))
    estimated = validate_scene(scene(name, estimated=True))

    assert estimated.status is FitStatus.INVALID
    assert [i for i in estimated.issues if i.code is not IssueCode.ROOM_SIZE_ESTIMATED] == (
        measured.issues
    )


def test_older_documents_count_as_measured() -> None:
    document = upgrade_document(
        json.loads((GOLDEN / "valid_complete_bedroom.json").read_text("utf-8"))["scene"]
    )
    assert "size_estimated" not in document["room"]
    assert SceneDocument.model_validate(document).room.size_estimated is False
