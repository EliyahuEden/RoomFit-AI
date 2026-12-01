"""Read-only share links: the owner makes and turns them off; anyone with one can look."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.db import share_links
from roomfit.db.session import get_session
from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.report import ValidationReport

owner_router = APIRouter(prefix="/api/v1/projects/{project_id}/share-links")
public_router = APIRouter(prefix="/api/v1/shared")

ERRORS: dict[int | str, dict[str, Any]] = (
    UNAUTHORIZED | NOT_FOUND | {409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}}
)
TOKEN_PATTERN = r"^[A-Za-z0-9_-]{20,100}$"


class CreateShareLink(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The saved version to show. Later saves never change what the link shows.
    revision: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
    expires_in_days: Literal[1, 7, 30] = 7


class ShareLinkSummary(BaseModel):
    id: uuid.UUID
    revision: int
    created_at: datetime
    expires_at: datetime


class CreatedShareLink(ShareLinkSummary):
    # Shown once. Only its hash is stored, so it cannot be shown again.
    token: str


class SharedRoom(BaseModel):
    """What anyone with the link sees. Nothing about the owner."""

    name: str
    revision: int
    shared_at: datetime
    expires_at: datetime
    scene: SceneDocument
    # Recomputed on every request, like the owner's own view.
    report: ValidationReport


def _summary(link: Any) -> ShareLinkSummary:
    return ShareLinkSummary(
        id=link.id, revision=link.revision, created_at=link.created_at, expires_at=link.expires_at
    )


@owner_router.post("", operation_id="createShareLink", status_code=201, responses=ERRORS)
def create_link(
    project_id: uuid.UUID,
    body: CreateShareLink,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> CreatedShareLink:
    link, token = share_links.create(db, user, project_id, body.revision, body.expires_in_days)
    return CreatedShareLink(**_summary(link).model_dump(), token=token)


@owner_router.get("", operation_id="listShareLinks", responses=UNAUTHORIZED | NOT_FOUND)
def list_links(
    project_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> list[ShareLinkSummary]:
    return [_summary(link) for link in share_links.list_active(db, user, project_id)]


@owner_router.delete(
    "/{link_id}",
    operation_id="revokeShareLink",
    status_code=204,
    responses=UNAUTHORIZED | NOT_FOUND,
)
def revoke_link(
    project_id: uuid.UUID,
    link_id: uuid.UUID,
    db: Session = Depends(get_session),
    user: uuid.UUID = Depends(current_user_id),
) -> Response:
    share_links.revoke(db, user, project_id, link_id)
    return Response(status_code=204)


@public_router.get("/{token}", operation_id="getSharedRoom", responses=NOT_FOUND)
def shared_room(
    token: Annotated[str, Path(pattern=TOKEN_PATTERN)],
    response: Response,
    db: Session = Depends(get_session),
) -> SharedRoom:
    name, link, scene = share_links.resolve(db, token)
    # Shared rooms are private by default: keep them out of search engines.
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    return SharedRoom(
        name=name,
        revision=link.revision,
        shared_at=link.created_at,
        expires_at=link.expires_at,
        scene=scene,
        report=validate_scene(scene),
    )
