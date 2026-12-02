"""Surface textures from room photos: mark a patch, get a flat repeating texture.

People who can see the room can see its surfaces; people who can edit it can
make and delete them. Shared links don't reach them: viewers there see the
surface's average colour, which is kept in the scene.
"""

import logging
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from roomfit.api.photo_routes import ERRORS, StorageUnavailable, store_of
from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db import surfaces
from roomfit.db.models import RoomSurface
from roomfit.db.session import get_session
from roomfit.photos import keys
from roomfit.photos.surface import make_surface
from roomfit.storage import StorageError

logger = logging.getLogger("roomfit")
router = APIRouter(prefix="/api/v1/projects/{project_id}/surfaces")

Fraction = Annotated[float, Field(ge=0, le=1)]
TileMm = Annotated[int, Field(ge=50, le=10_000)]


class NewSurface(BaseModel):
    photo_id: uuid.UUID
    # Top-left, top-right, bottom-right, bottom-left of the patch as seen in the
    # photo, as fractions of the photo's width and height.
    corners: Annotated[list[tuple[Fraction, Fraction]], Field(min_length=4, max_length=4)]
    tile_width_mm: TileMm
    tile_height_mm: TileMm


class SurfaceOut(BaseModel):
    id: uuid.UUID
    photo_id: uuid.UUID
    tile_width_mm: int
    tile_height_mm: int
    width: int
    height: int
    # The average colour, shown wherever the texture can't be.
    color: str
    created_at: datetime


def surface_out(surface: RoomSurface) -> SurfaceOut:
    return SurfaceOut.model_validate(surface, from_attributes=True)


@router.post(
    "",
    operation_id="createSurface",
    status_code=201,
    responses=ERRORS | {422: {"model": ErrorResponse}},
)
async def create_surface(
    project_id: uuid.UUID,
    body: NewSurface,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> SurfaceOut:
    settings: Settings = request.app.state.settings
    store = store_of(request)

    def save() -> SurfaceOut:
        photo = surfaces.source_photo(
            db, user_id, project_id, body.photo_id, settings.max_surfaces_per_room
        )
        try:
            image = store.get(keys.image_key(photo.id))
        except StorageError as error:
            db.rollback()
            logger.error("photo not read for a surface: %s", error)
            raise StorageUnavailable from error
        made = make_surface(
            image, [(x, y) for x, y in body.corners], body.tile_width_mm, body.tile_height_mm
        )
        surface = RoomSurface(
            id=uuid.uuid4(),
            project_id=project_id,
            photo_id=photo.id,
            owner_id=user_id,
            corners=[list(c) for c in body.corners],
            tile_width_mm=body.tile_width_mm,
            tile_height_mm=body.tile_height_mm,
            width=made.width,
            height=made.height,
            color=made.color,
        )
        try:
            store.put(keys.surface_key(surface.id), made.image, "image/jpeg")
        except StorageError as error:
            db.rollback()
            logger.error("surface not stored: %s", error)
            raise StorageUnavailable from error
        db.add(surface)
        try:
            db.commit()
        except Exception:
            store.delete(keys.surface_key(surface.id))
            raise
        db.refresh(surface)
        return surface_out(surface)

    return await run_in_threadpool(save)


@router.get("", operation_id="listSurfaces", responses=UNAUTHORIZED | NOT_FOUND)
def list_surfaces(
    project_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> list[SurfaceOut]:
    return [surface_out(s) for s in surfaces.list_surfaces(db, user_id, project_id)]


@router.get(
    "/{surface_id}/image",
    operation_id="getSurfaceImage",
    responses=ERRORS | {200: {"content": {"image/jpeg": {}}}},
    response_class=Response,
)
def surface_image(
    project_id: uuid.UUID,
    surface_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    surface = surfaces.get_surface(db, user_id, project_id, surface_id)
    try:
        data = store_of(request).get(keys.surface_key(surface.id))
    except StorageError as error:
        logger.error("surface not read: %s", error)
        raise StorageUnavailable from error
    return Response(data, media_type="image/jpeg", headers={"Content-Disposition": "inline"})


@router.delete(
    "/{surface_id}",
    operation_id="deleteSurface",
    status_code=204,
    responses=UNAUTHORIZED | NOT_FOUND,
)
def delete_surface(
    project_id: uuid.UUID,
    surface_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    surfaces.delete_surface(db, user_id, project_id, surface_id)
    return Response(status_code=204)
