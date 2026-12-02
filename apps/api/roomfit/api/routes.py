import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from roomfit.api.schemas import (
    CreateProjectRequest,
    DuplicateRequest,
    ErrorResponse,
    Health,
    HomeRequest,
    PreviewItem,
    ProjectCard,
    ProjectDetail,
    ProjectPreview,
    ProjectSummary,
    RenameRequest,
    RestoreRequest,
    RevisionDetail,
    RevisionSummary,
    SaveSceneRequest,
)
from roomfit.auth import current_user_id
from roomfit.catalog import TEMPLATES, FurnitureTemplate
from roomfit.db import photos, repository
from roomfit.db.models import Project
from roomfit.db.repository import Role
from roomfit.db.session import get_session
from roomfit.geometry import ENGINE_VERSION, SceneDocument, validate_scene
from roomfit.geometry.footprint import footprint
from roomfit.geometry.models import DimensionSource
from roomfit.geometry.report import ValidationReport

router = APIRouter(prefix="/api")

INVALID: dict[int | str, dict[str, Any]] = {422: {"model": ErrorResponse}}
UNAUTHORIZED: dict[int | str, dict[str, Any]] = {401: {"model": ErrorResponse}}
NOT_FOUND: dict[int | str, dict[str, Any]] = {404: {"model": ErrorResponse}}
CONFLICT: dict[int | str, dict[str, Any]] = {409: {"model": ErrorResponse}}


@router.get("/health", operation_id="health")
def health(session: Session = Depends(get_session)) -> Health:
    session.execute(text("SELECT 1"))
    return Health(status="ok", engine_version=ENGINE_VERSION)


@router.get("/v1/furniture-templates", operation_id="listFurnitureTemplates")
def furniture_templates() -> list[FurnitureTemplate]:
    return TEMPLATES


@router.post("/v1/validate", operation_id="validateScene", responses=UNAUTHORIZED | INVALID)
def validate(scene: SceneDocument, _user: uuid.UUID = Depends(current_user_id)) -> ValidationReport:
    return validate_scene(scene)


@router.get("/v1/projects", operation_id="listProjects", responses=UNAUTHORIZED)
def list_projects(
    archived: bool = False,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[ProjectCard]:
    cards = []
    for project in repository.list_projects(session, user, archived):
        _, scene = repository.get_project(session, user, project.id)
        cards.append(_card(project, scene, "owner"))
    # Rooms others invited you into are listed with your own; archiving is the owner's.
    if not archived:
        for project in repository.list_shared(session, user):
            _, scene = repository.get_project(session, user, project.id, "view")
            cards.append(_card(project, scene, repository.role_of(session, user, project)))
    return cards


@router.post(
    "/v1/projects",
    operation_id="createProject",
    status_code=201,
    responses=UNAUTHORIZED | INVALID | CONFLICT,
)
def create_project(
    body: CreateProjectRequest,
    request: Request,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectDetail:
    limit = request.app.state.settings.max_projects_per_user
    project = repository.create_project(session, user, body.name, body.scene, limit)
    return _detail(project, body.scene)


@router.get(
    "/v1/projects/{project_id}", operation_id="getProject", responses=UNAUTHORIZED | NOT_FOUND
)
def get_project(
    project_id: uuid.UUID,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectDetail:
    project, scene = repository.get_project(session, user, project_id, "view")
    return _detail(project, scene, repository.role_of(session, user, project))


@router.put(
    "/v1/projects/{project_id}/scene",
    operation_id="saveScene",
    responses=UNAUTHORIZED | NOT_FOUND | CONFLICT | INVALID,
)
def save_scene(
    project_id: uuid.UUID,
    body: SaveSceneRequest,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectDetail:
    # A scene with collisions is still saved: it is the user's work in progress,
    # and the response says plainly that it does not fit.
    project = repository.save_scene(session, user, project_id, body.expected_revision, body.scene)
    return _detail(project, body.scene, repository.role_of(session, user, project))


@router.patch(
    "/v1/projects/{project_id}",
    operation_id="renameProject",
    responses=UNAUTHORIZED | NOT_FOUND | INVALID,
)
def rename_project(
    project_id: uuid.UUID,
    body: RenameRequest,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectSummary:
    return _summary(repository.rename_project(session, user, project_id, body.name))


@router.put(
    "/v1/projects/{project_id}/home",
    operation_id="setProjectHome",
    responses=UNAUTHORIZED | NOT_FOUND | INVALID,
)
def set_project_home(
    project_id: uuid.UUID,
    body: HomeRequest,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectSummary:
    return _summary(repository.set_home(session, user, project_id, body.home or None))


@router.post(
    "/v1/projects/{project_id}/archive",
    operation_id="archiveProject",
    responses=UNAUTHORIZED | NOT_FOUND,
)
def archive_project(
    project_id: uuid.UUID,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectSummary:
    return _summary(repository.set_archived(session, user, project_id, True))


@router.post(
    "/v1/projects/{project_id}/unarchive",
    operation_id="unarchiveProject",
    responses=UNAUTHORIZED | NOT_FOUND,
)
def unarchive_project(
    project_id: uuid.UUID,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectSummary:
    return _summary(repository.set_archived(session, user, project_id, False))


@router.delete(
    "/v1/projects/{project_id}",
    operation_id="deleteProject",
    status_code=204,
    responses=UNAUTHORIZED | NOT_FOUND,
)
def delete_project(
    project_id: uuid.UUID,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    repository.delete_project(session, user, project_id)
    return Response(status_code=204)


@router.post(
    "/v1/projects/{project_id}/duplicate",
    operation_id="duplicateProject",
    status_code=201,
    responses=UNAUTHORIZED | NOT_FOUND | CONFLICT | INVALID,
)
def duplicate_project(
    project_id: uuid.UUID,
    body: DuplicateRequest,
    request: Request,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectDetail:
    settings = request.app.state.settings
    project, scene = repository.duplicate_project(
        session, user, project_id, body.name, settings.max_projects_per_user
    )
    # The copy is saved first; its photos follow, copied by a background job.
    photos.copy_into(session, user, project_id, project.id, settings.max_photos_per_user)
    session.commit()
    return _detail(project, scene)


@router.get(
    "/v1/projects/{project_id}/revisions",
    operation_id="listRevisions",
    responses=UNAUTHORIZED | NOT_FOUND,
)
def list_revisions(
    project_id: uuid.UUID,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[RevisionSummary]:
    _, rows = repository.list_revisions(session, user, project_id)
    return [
        RevisionSummary(
            revision=row.revision,
            created_at=row.created_at,
            origin=row.origin or ("created" if row.revision == 1 else "unknown"),
            item_count=len(row.document.get("items", [])),
        )
        for row in rows
    ]


@router.get(
    "/v1/projects/{project_id}/revisions/{revision}",
    operation_id="getRevision",
    responses=UNAUTHORIZED | NOT_FOUND,
)
def get_revision(
    project_id: uuid.UUID,
    revision: int,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> RevisionDetail:
    scene = repository.revision_scene(session, user, project_id, revision)
    return RevisionDetail(revision=revision, scene=scene, report=validate_scene(scene))


@router.post(
    "/v1/projects/{project_id}/revisions/{revision}/restore",
    operation_id="restoreRevision",
    responses=UNAUTHORIZED | NOT_FOUND | CONFLICT | INVALID,
)
def restore_revision(
    project_id: uuid.UUID,
    revision: int,
    body: RestoreRequest,
    session: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> ProjectDetail:
    repository.restore_revision(session, user, project_id, revision, body.expected_revision)
    # One read, so the scene and its revision number always belong together.
    project, scene = repository.get_project(session, user, project_id, "edit")
    return _detail(project, scene, repository.role_of(session, user, project))


def _card(project: Project, scene: SceneDocument, role: Role = "owner") -> ProjectCard:
    return ProjectCard(
        **_summary(project, role).model_dump(),
        preview=ProjectPreview(
            outline=[(v.x_mm, v.y_mm) for v in scene.room.vertices],
            items=[
                PreviewItem(kind=item.kind.value, corners=footprint(item)) for item in scene.items
            ],
        ),
        status=validate_scene(scene).status,
        item_count=len(scene.items),
        unconfirmed_count=sum(
            item.dimension_source is DimensionSource.UNCONFIRMED for item in scene.items
        ),
        geometry_status=scene.room.geometry_status
        or ("estimated" if scene.room.size_estimated else "measured"),
    )


def _summary(project: Project, role: Role = "owner") -> ProjectSummary:
    return ProjectSummary(
        role=role,
        id=project.id,
        name=project.name,
        revision=project.current_revision,
        updated_at=project.updated_at,
        archived=project.archived_at is not None,
        # The owner's own grouping; people they invite don't see it.
        home=project.home if role == "owner" else None,
    )


def _detail(project: Project, scene: SceneDocument, role: Role = "owner") -> ProjectDetail:
    return ProjectDetail(
        **_summary(project, role).model_dump(), scene=scene, report=validate_scene(scene)
    )
