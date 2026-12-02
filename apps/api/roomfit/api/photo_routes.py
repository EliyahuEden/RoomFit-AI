"""Room photos: upload, list, view and delete. Only the room's owner can do any of it.

Photos are uploaded as the raw file (Content-Type image/jpeg, image/png or
image/webp), not as a form. A background job removes all metadata; until
then a photo is `processing` and cannot be viewed.
"""

import logging
import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db import photos
from roomfit.db.models import Photo
from roomfit.db.session import get_session
from roomfit.photos import keys
from roomfit.storage import ObjectStore, StorageError

logger = logging.getLogger("roomfit")
router = APIRouter(prefix="/api/v1/projects/{project_id}/photos")
UPLOAD_PATH = r"^/api/v1/projects/[^/]+/photos$"

ERRORS: dict[int | str, dict[str, Any]] = (
    UNAUTHORIZED
    | NOT_FOUND
    | {
        409: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        415: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    }
)

# The first bytes of each accepted format, so a mislabelled file is refused early.
SIGNATURES: dict[str, Callable[[bytes], bool]] = {
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda b: len(b) > 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP",
}


class UnsupportedPhoto(Exception):
    pass


class PhotoTooLarge(Exception):
    pass


class PhotoNotReady(Exception):
    pass


class StorageUnavailable(Exception):
    pass


class PhotoColour(BaseModel):
    hex: str
    share: float


class PhotoSummary(BaseModel):
    id: uuid.UUID
    status: Literal["processing", "ready", "failed"]
    width: int | None
    height: int | None
    # low_resolution, too_dark, too_bright or blurry: hints for a better reference photo.
    notes: list[str]
    colours: list[PhotoColour]
    # Which walls of the room the photo shows (wall indexes), for coverage.
    walls: list[int]
    # Why processing failed, in words for the user.
    failure: str | None
    created_at: datetime


def summary(photo: Photo) -> PhotoSummary:
    return PhotoSummary.model_validate(photo, from_attributes=True)


def store_of(request: Request) -> ObjectStore:
    store: ObjectStore = request.app.state.object_store
    return store


async def read_upload(request: Request) -> tuple[bytes, str]:
    """The uploaded file and its type, refused early if too big or not a photo."""
    settings: Settings = request.app.state.settings
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    data = await request.body()
    if len(data) > settings.max_photo_bytes:
        raise PhotoTooLarge
    if content_type not in SIGNATURES or not SIGNATURES[content_type](data):
        raise UnsupportedPhoto
    return data, content_type


def store_upload(
    db: Session, store: ObjectStore, photo: Photo, data: bytes, content_type: str
) -> PhotoSummary:
    """Stores the file, then commits the row and its job: both exist, or neither."""
    try:
        store.put(keys.upload_key(photo.id), data, content_type)
    except StorageError as error:
        db.rollback()
        logger.error("photo upload not stored: %s", error)
        raise StorageUnavailable from error
    try:
        db.commit()
    except Exception:
        store.delete(keys.upload_key(photo.id))
        raise
    db.refresh(photo)
    return summary(photo)


def image_response(store: ObjectStore, photo: Photo, size: str) -> Response:
    if photo.status != "ready":
        raise PhotoNotReady
    key = keys.image_key(photo.id) if size == "full" else keys.thumbnail_key(photo.id)
    try:
        data = store.get(key)
    except StorageError as error:
        logger.error("photo not read: %s", error)
        raise StorageUnavailable from error
    return Response(data, media_type="image/jpeg", headers={"Content-Disposition": "inline"})


@router.post("", operation_id="uploadPhoto", status_code=201, responses=ERRORS)
async def upload_photo(
    project_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> PhotoSummary:
    settings: Settings = request.app.state.settings
    data, content_type = await read_upload(request)

    def save() -> PhotoSummary:
        photo = photos.start_upload(
            db,
            user_id,
            project_id,
            len(data),
            settings.max_photos_per_room,
            settings.max_photos_per_user,
        )
        return store_upload(db, store_of(request), photo, data, content_type)

    return await run_in_threadpool(save)


@router.get("", operation_id="listPhotos", responses=UNAUTHORIZED | NOT_FOUND)
def list_photos(
    project_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> list[PhotoSummary]:
    return [summary(p) for p in photos.list_photos(db, user_id, project_id)]


@router.get(
    "/{photo_id}/image",
    operation_id="getPhotoImage",
    responses=ERRORS | {200: {"content": {"image/jpeg": {}}}},
    response_class=Response,
)
def photo_image(
    project_id: uuid.UUID,
    photo_id: uuid.UUID,
    request: Request,
    size: Literal["full", "thumbnail"] = "full",
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    photo = photos.get_photo(db, user_id, project_id, photo_id)
    return image_response(store_of(request), photo, size)


class PhotoWalls(BaseModel):
    walls: list[Annotated[int, Field(ge=0, le=63)]] = Field(max_length=64)


@router.put("/{photo_id}/walls", operation_id="setPhotoWalls", responses=UNAUTHORIZED | NOT_FOUND)
def set_photo_walls(
    project_id: uuid.UUID,
    photo_id: uuid.UUID,
    body: PhotoWalls,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> PhotoSummary:
    return summary(photos.set_walls(db, user_id, project_id, photo_id, body.walls))


@router.delete(
    "/{photo_id}", operation_id="deletePhoto", status_code=204, responses=UNAUTHORIZED | NOT_FOUND
)
def delete_photo(
    project_id: uuid.UUID,
    photo_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    photos.delete_photo(db, user_id, project_id, photo_id)
    return Response(status_code=204)
