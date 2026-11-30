import uuid
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from roomfit.api.schemas import (
    CreateProjectRequest,
    ErrorResponse,
    Health,
    ProjectDetail,
    ProjectSummary,
    SaveSceneRequest,
)
from roomfit.auth import current_user_id
from roomfit.catalog import TEMPLATES, FurnitureTemplate
from roomfit.db import repository
from roomfit.db.models import Project
from roomfit.db.session import get_session
from roomfit.geometry import ENGINE_VERSION, SceneDocument, validate_scene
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
) -> list[ProjectSummary]:
    return [_summary(p) for p in repository.list_projects(session, user)]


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
