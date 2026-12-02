"""Layout options from the deterministic generator. Nothing here changes a room.

Choosing an option creates an ordinary proposal through the proposals API, so it
is previewed, checked again and applied only on the user's approval.
"""

import threading
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from roomfit.api.routes import UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.db import repository
from roomfit.db.session import get_session
from roomfit.layout import LayoutResult, generate_layouts
from roomfit.layout.generator import MAX_OPTIONS

router = APIRouter(prefix="/api/v1/projects/{project_id}/layouts")

ERRORS: dict[int | str, dict[str, Any]] = UNAUTHORIZED | {
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
    429: {"model": ErrorResponse},
}


class LayoutBusy(Exception):
    """This user already has a layout search running."""


class LayoutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The revision the user is looking at. Options are made for it alone.
    base_revision: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
    # Another seed gives other options; the same seed gives the same ones.
    seed: Annotated[int, Field(strict=True, ge=0, le=1_000_000)] = 0
    count: Annotated[int, Field(strict=True, ge=1, le=MAX_OPTIONS)] = MAX_OPTIONS


class LayoutResponse(LayoutResult):
    base_revision: int


# One search per user at a time: each can use a CPU core for seconds.
_running: set[uuid.UUID] = set()
_running_lock = threading.Lock()


@router.post("", operation_id="generateLayouts", responses=ERRORS)
def generate(
    project_id: uuid.UUID,
    body: LayoutRequest,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> LayoutResponse:
    # Options are applied through suggestions, so asking for them needs edit access.
    project, scene = repository.get_project(db, user, project_id, "edit")
    if project.current_revision != body.base_revision:
        raise repository.StaleRevision(project.current_revision)
    # Release the read before the long, CPU-only part.
    db.rollback()
    with _running_lock:
        if user in _running:
            raise LayoutBusy
        _running.add(user)
    try:
        result = generate_layouts(scene, seed=body.seed, count=body.count)
    finally:
        with _running_lock:
            _running.discard(user)
    return LayoutResponse(**result.model_dump(), base_revision=body.base_revision)
