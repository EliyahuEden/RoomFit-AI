import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from roomfit.geometry.models import Name, SceneDocument
from roomfit.geometry.report import FitStatus, ValidationReport


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CreateProjectRequest(_Request):
    name: Name
    scene: SceneDocument


class SaveSceneRequest(_Request):
    expected_revision: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
    scene: SceneDocument


class ProjectSummary(BaseModel):
    id: uuid.UUID
    name: str
    revision: int
    updated_at: datetime


class PreviewItem(BaseModel):
    kind: str
    corners: list[tuple[float, float]]


class ProjectPreview(BaseModel):
    """Enough to draw a small plan of the room. Computed, never stored."""

    outline: list[tuple[int, int]]
    items: list[PreviewItem]


class ProjectCard(ProjectSummary):
    preview: ProjectPreview
    status: FitStatus
    item_count: int
    unconfirmed_count: int


class RenameRequest(_Request):
    name: Name


class DuplicateRequest(_Request):
    name: Name


class RevisionSummary(BaseModel):
    revision: int
    created_at: datetime
    # created | edit | suggestion | undo | restore | unknown
    origin: str
    item_count: int


class RevisionDetail(BaseModel):
    revision: int
    scene: SceneDocument
    report: ValidationReport


class RestoreRequest(_Request):
    expected_revision: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]


class ProjectDetail(ProjectSummary):
    scene: SceneDocument
    # Recomputed from the stored scene on every response; never persisted.
    report: ValidationReport


class ErrorBody(BaseModel):
    code: str
    message: str
    current_revision: int | None = None


class ErrorResponse(BaseModel):
    error: ErrorBody


class Health(BaseModel):
    status: str
    engine_version: str
