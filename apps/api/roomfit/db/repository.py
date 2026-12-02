"""Project storage. Every query is scoped to the user; there is no unscoped lookup.

Access is asked for explicitly: "own" (the default) for the owner only, "edit"
for the owner and editors, "view" for anyone invited. A call that doesn't say
gets the narrowest. The agent goes through these functions too, so it can never
reach further than the user it acts for.
"""

import uuid
from typing import Literal

from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from roomfit.db.models import Photo, Project, ProjectMember, SceneRevision, User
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


Access = Literal["own", "edit", "view"]
Role = Literal["owner", "editor", "viewer"]
ROLES_FOR: dict[Access, tuple[str, ...]] = {
    "own": (),
    "edit": ("editor",),
    "view": ("editor", "viewer"),
}


def allowed(user_id: uuid.UUID, need: Access) -> ColumnElement[bool]:
    """Rows of Project this user may reach at this level."""
    owner = Project.owner_id == user_id
    roles = ROLES_FOR[need]
    if not roles:
        return owner
    member = exists(
        select(ProjectMember.user_id).where(
            ProjectMember.project_id == Project.id,
            ProjectMember.user_id == user_id,
            ProjectMember.role.in_(roles),
        )
    )
    return or_(owner, member)


def role_of(session: Session, user_id: uuid.UUID, project: Project) -> Role:
    if project.owner_id == user_id:
        return "owner"
    role = session.scalar(
        select(ProjectMember.role).where(
            ProjectMember.project_id == project.id, ProjectMember.user_id == user_id
        )
    )
    return "editor" if role == "editor" else "viewer"


def list_shared(session: Session, user_id: uuid.UUID) -> list[Project]:
    """Rooms others invited this user into."""
    query = (
        select(Project)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user_id)
        .order_by(Project.updated_at.desc(), Project.id)
    )
    return list(session.scalars(query))


def list_projects(session: Session, owner_id: uuid.UUID, archived: bool = False) -> list[Project]:
    shown = Project.archived_at.is_not(None) if archived else Project.archived_at.is_(None)
    query = (
        select(Project)
        .where(Project.owner_id == owner_id, shown)
        .order_by(Project.updated_at.desc(), Project.id)
    )
    return list(session.scalars(query))


def get_project(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, need: Access = "own"
) -> tuple[Project, SceneDocument]:
    query = (
        select(Project, SceneRevision)
        .join(
            SceneRevision,
            (SceneRevision.project_id == Project.id)
            & (SceneRevision.revision == Project.current_revision),
        )
        .where(Project.id == project_id, allowed(owner_id, need))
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
            allowed(owner_id, "edit"),
            Project.current_revision == expected_revision,
        )
        .values(current_revision=next_revision, updated_at=func.now())
        .returning(Project)
    ).scalar_one_or_none()

    if claimed is None:
        session.rollback()
        project, stored = get_project(session, owner_id, project_id, "edit")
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


def lock_project(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, need: Access = "own"
) -> Project:
    """Row lock held until commit. Saves update this row, so they wait too."""
    query = (
        select(Project)
        .where(Project.id == project_id, allowed(owner_id, need))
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
    project, _ = get_project(session, owner_id, project_id, "view")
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
    get_project(session, owner_id, project_id, "view")  # access first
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
    project = lock_project(session, owner_id, project_id, "edit")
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


def set_home(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, home: str | None
) -> Project:
    """The owner's grouping of their rooms. Not shown to people they invite."""
    project = lock_project(session, owner_id, project_id)
    project.home = home
    session.commit()
    session.refresh(project)
    return project


def set_archived(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, archived: bool
) -> Project:
    """Archived rooms leave the main list but keep everything, links included."""
    project = lock_project(session, owner_id, project_id)
    if archived and project.archived_at is None:
        project.archived_at = func.now()
    elif not archived:
        project.archived_at = None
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
    # Anyone who can open a room can make their own copy of it.
    _, scene = get_project(session, owner_id, project_id, "view")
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
