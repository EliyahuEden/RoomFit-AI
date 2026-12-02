"""Proposal storage and the approval state machine.

    pending ──apply──► applied ──undo──► undone
       └─────reject──► rejected

Creating a proposal never changes a room. Only `apply` and `undo` write a scene
revision, each guarded by the revision the user was looking at. Every function is
scoped by owner, through the project.
"""

import uuid
from datetime import UTC, datetime

from pydantic import TypeAdapter
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.db import repository
from roomfit.db.models import Project, Proposal, SceneRevision
from roomfit.geometry import ENGINE_VERSION, SceneDocument, validate_scene
from roomfit.geometry.report import Severity
from roomfit.geometry.upgrade import upgrade_document
from roomfit.proposals.compare import DISRUPTIVE_MOVES, moved_existing
from roomfit.proposals.operations import Operation, apply_operations

MAX_PENDING_PER_PROJECT = 20
MAX_PER_PROJECT = 500
LIST_LIMIT = 30


class ProposalNotFound(Exception):
    pass


class ProposalStale(Exception):
    """The room changed after the suggestion was made."""

    def __init__(self, current_revision: int) -> None:
        super().__init__(current_revision)
        self.current_revision = current_revision


class ProposalClosed(Exception):
    pass


class HasConflicts(Exception):
    def __init__(self, count: int) -> None:
        super().__init__(count)
        self.count = count


class IsDisruptive(Exception):
    def __init__(self, count: int) -> None:
        super().__init__(count)
        self.count = count


class UndoUnavailable(Exception):
    pass


class TooManyProposals(Exception):
    pass


def scene_at(db: Session, project_id: uuid.UUID, revision: int) -> SceneDocument:
    """A stored revision. Callers must already have checked who owns the project."""
    row = db.get(SceneRevision, (project_id, revision))
    assert row is not None, "revisions are append-only and a proposal's base always exists"
    return SceneDocument.model_validate(upgrade_document(row.document))


def create(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    base_revision: int,
    title: str,
    operations: list[Operation],
    source: str,
    notes: dict[str, str] | None = None,
    agent_run_id: uuid.UUID | None = None,
) -> tuple[Proposal, Project]:
    # Locking the project serialises creation, so the limits cannot be raced past.
    project = repository.lock_project(db, owner_id, project_id, "edit")
    if project.current_revision != base_revision:
        raise ProposalStale(project.current_revision)
    counts = db.execute(
        select(
            func.count(),
            func.count().filter(
                Proposal.state == "pending", Proposal.base_revision == base_revision
            ),
        ).where(Proposal.project_id == project_id)
    ).one()
    if counts[0] >= MAX_PER_PROJECT or counts[1] >= MAX_PENDING_PER_PROJECT:
        raise TooManyProposals

    candidate = apply_operations(scene_at(db, project_id, base_revision), operations)
    proposal = Proposal(
        id=uuid.uuid4(),
        project_id=project_id,
        created_by=owner_id,
        title=title,
        source=source,
        notes=notes,
        agent_run_id=agent_run_id,
        operations=[operation.model_dump(mode="json") for operation in operations],
        base_revision=base_revision,
        # What the engine said at creation, kept for audit. It is never shown as
        # the current result: that is recomputed on every read.
        engine_version=ENGINE_VERSION,
        status_at_creation=validate_scene(candidate).status.value,
        state="pending",
        created_at=datetime.now(UTC),
    )
    db.add(proposal)
    db.commit()
    return proposal, project


def list_for_project(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[list[Proposal], Project]:
    project, _ = repository.get_project(db, owner_id, project_id, "view")
    query = (
        select(Proposal)
        .where(Proposal.project_id == project_id)
        .order_by(Proposal.created_at.desc(), Proposal.id)
        .limit(LIST_LIMIT)
    )
    return list(db.scalars(query)), project


def get(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, proposal_id: uuid.UUID
) -> tuple[Proposal, Project]:
    project, _ = repository.get_project(db, owner_id, project_id, "view")
    proposal = db.get(Proposal, proposal_id)
    if proposal is None or proposal.project_id != project_id:
        raise ProposalNotFound
    return proposal, project


def apply(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    expected_revision: int,
    accept_conflicts: bool,
    accept_disruptive: bool = False,
) -> Proposal:
    project = repository.lock_project(db, owner_id, project_id, "edit")
    proposal = _lock_proposal(db, project_id, proposal_id)

    if proposal.state == "applied" and proposal.base_revision == expected_revision:
        db.rollback()  # a retry of an apply that already succeeded: change nothing
        return _reload(db, proposal_id)
    if proposal.state != "pending":
        raise ProposalClosed
    if not (proposal.base_revision == expected_revision == project.current_revision):
        raise ProposalStale(project.current_revision)

    # Rebuilt and re-validated now, by the current engine, from stored data. Nothing
    # the client sends can influence what gets written.
    base = scene_at(db, project_id, proposal.base_revision)
    candidate = apply_operations(base, stored_operations(proposal))
    errors = sum(i.severity is Severity.ERROR for i in validate_scene(candidate).issues)
    if errors and not accept_conflicts:
        raise HasConflicts(errors)
    moved = moved_existing(base, candidate)
    if len(moved) >= DISRUPTIVE_MOVES and not accept_disruptive:
        raise IsDisruptive(len(moved))

    repository.add_revision(db, project, candidate, owner_id, "suggestion")
    proposal.state = "applied"
    proposal.applied_revision = project.current_revision
    proposal.decided_at = datetime.now(UTC)
    db.commit()
    return proposal


def reject(
    db: Session, owner_id: uuid.UUID, project_id: uuid.UUID, proposal_id: uuid.UUID
) -> Proposal:
    repository.lock_project(db, owner_id, project_id, "edit")
    proposal = _lock_proposal(db, project_id, proposal_id)
    if proposal.state == "rejected":
        db.rollback()
        return _reload(db, proposal_id)
    if proposal.state != "pending":
        raise ProposalClosed
    proposal.state = "rejected"
    proposal.decided_at = datetime.now(UTC)
    db.commit()
    return proposal


def undo(
    db: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    expected_revision: int,
) -> Proposal:
    """Restore the scene from before the proposal, as a new revision.

    Only while the applied revision is still the latest: otherwise "undo" would
    silently throw away work saved afterwards.
    """
    project = repository.lock_project(db, owner_id, project_id, "edit")
    proposal = _lock_proposal(db, project_id, proposal_id)
    if proposal.state == "undone" and proposal.applied_revision == expected_revision:
        db.rollback()
        return _reload(db, proposal_id)
    if proposal.state != "applied":
        raise ProposalClosed
    if not (proposal.applied_revision == expected_revision == project.current_revision):
        raise UndoUnavailable

    base = scene_at(db, project_id, proposal.base_revision)
    repository.add_revision(db, project, base, owner_id, "undo")
    proposal.state = "undone"
    proposal.decided_at = datetime.now(UTC)
    db.commit()
    return proposal


_OPERATIONS: TypeAdapter[list[Operation]] = TypeAdapter(list[Operation])


def stored_operations(proposal: Proposal) -> list[Operation]:
    return _OPERATIONS.validate_python(proposal.operations)


def _lock_proposal(db: Session, project_id: uuid.UUID, proposal_id: uuid.UUID) -> Proposal:
    query = (
        select(Proposal)
        .where(Proposal.id == proposal_id, Proposal.project_id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    proposal = db.scalars(query).first()
    if proposal is None:
        raise ProposalNotFound
    return proposal


def _reload(db: Session, proposal_id: uuid.UUID) -> Proposal:
    proposal = db.get(Proposal, proposal_id)
    assert proposal is not None
    return proposal
