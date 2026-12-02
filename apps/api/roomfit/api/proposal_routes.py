"""HTTP access to proposals. Applying is only ever a signed-in user's own request."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.orm import Session

from roomfit.api.routes import UNAUTHORIZED, _detail
from roomfit.api.schemas import ErrorResponse, ProjectDetail
from roomfit.auth import current_user_id
from roomfit.db import proposals, repository
from roomfit.db.models import Project, Proposal
from roomfit.db.session import get_session
from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.report import ValidationIssue, ValidationReport
from roomfit.layout.design_rules import DesignScore, design_score
from roomfit.proposals.compare import Change, is_disruptive, issue_differences, scene_changes
from roomfit.proposals.operations import MAX_OPERATIONS, Operation, apply_operations

router = APIRouter(prefix="/api/v1/projects/{project_id}/proposals")

ERRORS: dict[int | str, dict[str, Any]] = UNAUTHORIZED | {
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}

DESIGN_PROFILE = "balanced"
Revision = Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CreateProposalRequest(_Request):
    # There is no "source" or "state" here: the server decides both.
    base_revision: Revision
    title: Title
    operations: list[Operation] = Field(min_length=1, max_length=MAX_OPERATIONS)


class ApplyRequest(_Request):
    # The revision the user was looking at when approving.
    expected_revision: Revision
    # Must be true to apply a suggestion that still has conflicts.
    accept_conflicts: Annotated[bool, Field(strict=True)] = False
    # Must be true to apply a suggestion that moves several pieces already placed.
    accept_disruptive: Annotated[bool, Field(strict=True)] = False


class UndoRequest(_Request):
    expected_revision: Revision


class ProposalSummary(BaseModel):
    id: uuid.UUID
    title: str
    source: str
    state: str
    base_revision: int
    applied_revision: int | None
    created_at: datetime
    decided_at: datetime | None
    # Pending, but the room has been saved since, so it can no longer be applied.
    stale: bool
    can_undo: bool


class ProposalDetail(ProposalSummary):
    changes: list[Change]
    # Per item id, written by the assistant. Unverified, unlike everything else here.
    notes: dict[str, str]
    candidate_scene: SceneDocument
    candidate_report: ValidationReport
    base_report: ValidationReport
    introduced: list[ValidationIssue]
    resolved: list[ValidationIssue]
    # Moves DISRUPTIVE_MOVES or more pieces already in the room: needs confirming.
    disruptive: bool
    # Design preferences (docs/08), scored before and after with the Balanced weights.
    design_before: DesignScore
    design_after: DesignScore


class DecisionResult(BaseModel):
    proposal: ProposalSummary
    # The room as it is now, with the revision that scene belongs to.
    project: ProjectDetail


def _summary(proposal: Proposal, project: Project) -> ProposalSummary:
    return ProposalSummary(
        id=proposal.id,
        title=proposal.title,
        source=proposal.source,
        state=proposal.state,
        base_revision=proposal.base_revision,
        applied_revision=proposal.applied_revision,
        created_at=proposal.created_at,
        decided_at=proposal.decided_at,
        stale=proposal.state == "pending" and proposal.base_revision != project.current_revision,
        can_undo=proposal.state == "applied"
        and proposal.applied_revision == project.current_revision,
    )


def _full(db: Session, proposal: Proposal, project: Project) -> ProposalDetail:
    base = proposals.scene_at(db, proposal.project_id, proposal.base_revision)
    candidate = apply_operations(base, proposals.stored_operations(proposal))
    base_report, candidate_report = validate_scene(base), validate_scene(candidate)
    introduced, resolved = issue_differences(base_report, candidate_report)
    return ProposalDetail(
        **_summary(proposal, project).model_dump(),
        changes=scene_changes(base, candidate),
        notes=proposal.notes or {},
        candidate_scene=candidate,
        candidate_report=candidate_report,
        base_report=base_report,
        introduced=introduced,
        resolved=resolved,
        disruptive=is_disruptive(base, candidate),
        design_before=design_score(base, DESIGN_PROFILE, report=base_report),
        design_after=design_score(candidate, DESIGN_PROFILE, report=candidate_report, before=base),
    )


def _decision(db: Session, user: uuid.UUID, proposal: Proposal) -> DecisionResult:
    # One read, so the scene and its revision number always belong together.
    project, scene = repository.get_project(db, user, proposal.project_id, "edit")
    role = repository.role_of(db, user, project)
    return DecisionResult(
        proposal=_summary(proposal, project), project=_detail(project, scene, role)
    )


@router.post("", operation_id="createProposal", status_code=201, responses=ERRORS)
def create_proposal(
    project_id: uuid.UUID,
    body: CreateProposalRequest,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProposalDetail:
    proposal, project = proposals.create(
        db, user, project_id, body.base_revision, body.title, body.operations, source="manual"
    )
    return _full(db, proposal, project)


@router.get("", operation_id="listProposals", responses=ERRORS)
def list_proposals(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[ProposalSummary]:
    found, project = proposals.list_for_project(db, user, project_id)
    return [_summary(p, project) for p in found]


@router.get("/{proposal_id}", operation_id="getProposal", responses=ERRORS)
def get_proposal(
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProposalDetail:
    proposal, project = proposals.get(db, user, project_id, proposal_id)
    return _full(db, proposal, project)


@router.post("/{proposal_id}/apply", operation_id="applyProposal", responses=ERRORS)
def apply_proposal(
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    body: ApplyRequest,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> DecisionResult:
    proposal = proposals.apply(
        db,
        user,
        project_id,
        proposal_id,
        body.expected_revision,
        body.accept_conflicts,
        body.accept_disruptive,
    )
    return _decision(db, user, proposal)


@router.post("/{proposal_id}/reject", operation_id="rejectProposal", responses=ERRORS)
def reject_proposal(
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> DecisionResult:
    return _decision(db, user, proposals.reject(db, user, project_id, proposal_id))


@router.post("/{proposal_id}/undo", operation_id="undoProposal", responses=ERRORS)
def undo_proposal(
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    body: UndoRequest,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> DecisionResult:
    proposal = proposals.undo(db, user, project_id, proposal_id, body.expected_revision)
    return _decision(db, user, proposal)
