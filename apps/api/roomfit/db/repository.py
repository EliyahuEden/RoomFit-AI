"""Project storage. Every query is scoped by owner_id; there is no unscoped lookup.

A future agent must go through these functions too, so it can never reach further
than the user it acts for.
"""

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from roomfit.db.models import Project, SceneRevision, User
from roomfit.geometry import SceneDocument
from roomfit.geometry.upgrade import upgrade_document


class ProjectNotFound(Exception):
    pass


class StaleRevision(Exception):
    def __init__(self, current_revision: int) -> None:
        super().__init__(current_revision)
        self.current_revision = current_revision


class ProjectLimitReached(Exception):
    pass


def list_projects(session: Session, owner_id: uuid.UUID) -> list[Project]:
    query = (
        select(Project)
        .where(Project.owner_id == owner_id, Project.archived_at.is_(None))
        .order_by(Project.updated_at.desc(), Project.id)
    )
    return list(session.scalars(query))


def get_project(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[Project, SceneDocument]:
    query = (
        select(Project, SceneRevision)
        .join(
            SceneRevision,
            (SceneRevision.project_id == Project.id)
            & (SceneRevision.revision == Project.current_revision),
        )
        .where(Project.id == project_id, Project.owner_id == owner_id)
        # Without this, an object already in the session keeps its old revision
        # number and could be paired with a newer revision's scene.
        .execution_options(populate_existing=True)
    )
    row = session.execute(query).first()
    if row is None:
        # Same answer for "missing" and "someone else's", so ids cannot be probed.
        raise ProjectNotFound
    project, revision = row
    # Old revisions are never rewritten; they are upgraded each time they are read.
    return project, SceneDocument.model_validate(upgrade_document(revision.document))


def create_project(
    session: Session, owner_id: uuid.UUID, name: str, scene: SceneDocument, limit: int
) -> Project:
    # Lock the owner row so concurrent creates cannot both slip under the limit.
    session.execute(select(User.id).where(User.id == owner_id).with_for_update())
    count = session.scalar(
        select(func.count()).select_from(Project).where(Project.owner_id == owner_id)
    )
    if (count or 0) >= limit:
        raise ProjectLimitReached
    project = Project(id=uuid.uuid4(), owner_id=owner_id, name=name, current_revision=1)
    session.add(project)
    session.flush()
    session.add(_revision(project.id, 1, scene, owner_id))
    session.commit()
    session.refresh(project)
    return project


def save_scene(
    session: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    expected_revision: int,
    scene: SceneDocument,
) -> Project:
    next_revision = expected_revision + 1
    # A single conditional UPDATE is the concurrency guard: of two writers holding
    # the same expected revision, the database lets exactly one match.
    claimed = session.execute(
        update(Project)
        .where(
            Project.id == project_id,
            Project.owner_id == owner_id,
            Project.current_revision == expected_revision,
        )
        .values(current_revision=next_revision, updated_at=func.now())
        .returning(Project)
    ).scalar_one_or_none()

    if claimed is None:
        session.rollback()
        project, stored = get_project(session, owner_id, project_id)
        # A retry of a save that already succeeded (lost response) is not a conflict.
        if project.current_revision == next_revision and stored == scene:
            return project
        raise StaleRevision(project.current_revision)

    session.add(_revision(project_id, next_revision, scene, owner_id))
    session.commit()
    # Return the row as our UPDATE left it. Re-reading here could pick up a later
    # writer's revision and hand the client a number its scene doesn't match.
    return claimed


def add_revision(
    session: Session, project: Project, scene: SceneDocument, author: uuid.UUID
) -> None:
    """Append the next revision. The caller must hold a row lock on `project`."""
    project.current_revision += 1
    project.updated_at = func.now()
    session.add(_revision(project.id, project.current_revision, scene, author))


def _revision(
    project_id: uuid.UUID, number: int, scene: SceneDocument, author: uuid.UUID
) -> SceneRevision:
    return SceneRevision(
        project_id=project_id,
        revision=number,
        schema_version=scene.schema_version,
        document=scene.model_dump(mode="json"),
        created_by=author,
    )
