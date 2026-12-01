"""Project storage. Every query is scoped by owner_id; there is no unscoped lookup.

A future agent must go through these functions too, so it can never reach further
than the user it acts for.
"""

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from roomfit.db.models import Photo, Project, SceneRevision, User
from roomfit.geometry import SceneDocument
from roomfit.geometry.upgrade import upgrade_document
from roomfit.photos.cleanup import schedule_file_deletion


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
    session.add(_revision(project.id, 1, scene, owner_id, "created"))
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

    session.add(_revision(project_id, next_revision, scene, owner_id, "edit"))
    session.commit()
    # Return the row as our UPDATE left it. Re-reading here could pick up a later
    # writer's revision and hand the client a number its scene doesn't match.
    return claimed


def add_revision(
    session: Session,
    project: Project,
    scene: SceneDocument,
    author: uuid.UUID,
    origin: str,
) -> None:
    """Append the next revision. The caller must hold a row lock on `project`."""
    project.current_revision += 1
    project.updated_at = func.now()
    session.add(_revision(project.id, project.current_revision, scene, author, origin))


def lock_project(session: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> Project:
    """Row lock held until commit. Saves update this row, so they wait too."""
    query = (
        select(Project)
        .where(Project.id == project_id, Project.owner_id == owner_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    project = session.scalars(query).first()
    if project is None:
        raise ProjectNotFound
    return project


# ---------------------------------------------------------------- history

HISTORY_LIMIT = 200


class RevisionNotFound(Exception):
    pass


def list_revisions(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID
) -> tuple[Project, list[SceneRevision]]:
    project, _ = get_project(session, owner_id, project_id)
    query = (
        select(SceneRevision)
        .where(SceneRevision.project_id == project_id)
        .order_by(SceneRevision.revision.desc())
        .limit(HISTORY_LIMIT)
    )
    return project, list(session.scalars(query))


def revision_scene(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, revision: int
) -> SceneDocument:
    get_project(session, owner_id, project_id)  # ownership first
    row = session.get(SceneRevision, (project_id, revision))
    if row is None:
        raise RevisionNotFound
    return SceneDocument.model_validate(upgrade_document(row.document))


def restore_revision(
    session: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    revision: int,
    expected_revision: int,
) -> Project:
    """Copy an earlier revision forward as a NEW revision. Nothing is overwritten."""
    project = lock_project(session, owner_id, project_id)
    row = session.get(SceneRevision, (project_id, revision))
    if row is None:
        session.rollback()
        raise RevisionNotFound
    scene = SceneDocument.model_validate(upgrade_document(row.document))
    if project.current_revision != expected_revision:
        latest = session.get(SceneRevision, (project_id, project.current_revision))
        # A retry of a restore that already succeeded is not a conflict.
        if (
            latest is not None
            and project.current_revision == expected_revision + 1
            and latest.origin == "restore"
            and SceneDocument.model_validate(upgrade_document(latest.document)) == scene
        ):
            session.rollback()
            return project
        current = project.current_revision
        session.rollback()
        raise StaleRevision(current)
    add_revision(session, project, scene, owner_id, "restore")
    session.commit()
    return project


# ---------------------------------------------------------------- project management


def rename_project(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, name: str
) -> Project:
    project = lock_project(session, owner_id, project_id)
    project.name = name
    project.updated_at = func.now()
    session.commit()
    session.refresh(project)
    return project


def delete_project(session: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> None:
    """Permanent. Revisions, proposals, assistant runs and photos cascade with it."""
    project = lock_project(session, owner_id, project_id)
    schedule_file_deletion(session, Photo.project_id == project.id)
    session.delete(project)
    session.commit()


def duplicate_project(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, name: str, limit: int
) -> tuple[Project, SceneDocument]:
    _, scene = get_project(session, owner_id, project_id)
    session.rollback()
    return create_project(session, owner_id, name, scene, limit), scene


def _revision(
    project_id: uuid.UUID,
    number: int,
    scene: SceneDocument,
    author: uuid.UUID,
    origin: str,
) -> SceneRevision:
    return SceneRevision(
        project_id=project_id,
        revision=number,
        schema_version=scene.schema_version,
        document=scene.model_dump(mode="json"),
        created_by=author,
        origin=origin,
    )
