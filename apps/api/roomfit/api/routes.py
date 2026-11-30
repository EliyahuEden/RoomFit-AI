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
from roomfit.db import repository
from roomfit.db.models import Project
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
    session: Session = Depends(get_session), user: uuid.UUID = Depends(current_user_id)
) -> list[ProjectCard]:
    cards = []
    for project in repository.list_projects(session, user):
        _, scene = repository.get_project(session, user, project.id)
        cards.append(_card(project, scene))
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
    project, scene = repository.get_project(session, user, project_id)
    return _detail(project, scene)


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
    return _detail(project, body.scene)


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
    limit = request.app.state.settings.max_projects_per_user
    project, scene = repository.duplicate_project(session, user, project_id, body.name, limit)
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
    project, scene = repository.get_project(session, user, project_id)
    return _detail(project, scene)


def _card(project: Project, scene: SceneDocument) -> ProjectCard:
    return ProjectCard(
        **_summary(project).model_dump(),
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
    )


def _summary(project: Project) -> ProjectSummary:
    return ProjectSummary(
        id=project.id,
        name=project.name,
        revision=project.current_revision,
        updated_at=project.updated_at,
    )


def _detail(project: Project, scene: SceneDocument) -> ProjectDetail:
    return ProjectDetail(
        **_summary(project).model_dump(), scene=scene, report=validate_scene(scene)
    )
