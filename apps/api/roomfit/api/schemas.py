import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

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
    # Archived rooms are listed apart; they keep their history and share links.
    archived: bool
    # Yours, or someone else's room you were invited into as an editor or a viewer.
    role: Literal["owner", "editor", "viewer"]
    # The home this room is grouped under, if any.
    home: str | None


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
    # How the room's shape was obtained; older rooms count from size_estimated.
    geometry_status: Literal["estimated", "calibrated", "measured"]


class RenameRequest(_Request):
    name: Name


class DuplicateRequest(_Request):
    name: Name


class HomeRequest(_Request):
    # Empty or null takes the room out of its home.
    home: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None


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
