"""The furniture library: the user's own pieces, sized by them, coloured from a photo.

A piece is drawn with a catalog family's model. Its photo is cleaned of
metadata like a room photo; its main colours are offered for the piece's
colour, which the user chooses. Nothing about size is taken from the photo.
"""

import uuid
from datetime import datetime
from typing import Any, Literal, Self

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from roomfit.api.photo_routes import ERRORS as PHOTO_ERRORS
from roomfit.api.photo_routes import (
    PhotoSummary,
    image_response,
    read_upload,
    store_of,
    store_upload,
    summary,
)
from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db import assets, library
from roomfit.db.models import FurnitureAsset, LibraryItem, Photo
from roomfit.db.session import get_session
from roomfit.furniture import CATALOG
from roomfit.geometry.models import (
    MAX_RUG_HEIGHT_MM,
    BuiltParams,
    CatalogId,
    DimensionSource,
    FootprintLength,
    HeightLength,
    HexColour,
    ItemKind,
    Name,
)

router = APIRouter(prefix="/api/v1/library")
UPLOAD_PATH = r"^/api/v1/library/[^/]+/photo$"
ERRORS: dict[int | str, dict[str, Any]] = (
    UNAUTHORIZED | NOT_FOUND | {409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}}
)


class LibraryItemFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    # The catalog model it is drawn with, and the finish that sets its material.
    family_id: CatalogId
    finish_id: CatalogId
    # Usually one of its photo's main colours; drawn instead of the finish's colour.
    color: HexColour | None = None
    # For legs, plinths and frames, when the piece has two colours.
    accent_color: HexColour | None = None
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    # "user_confirmed" only when the user measured the piece themselves.
    dimension_source: DimensionSource

    @model_validator(mode="after")
    def _known_look(self) -> Self:
        family = CATALOG.family(self.family_id)
        if family is None:
            raise ValueError("The catalog has no such furniture model.")
        if self.finish_id not in family.finishes:
            raise ValueError(f"{family.name} does not come in that finish.")
        if family.kind is ItemKind.RUG and self.height_mm > MAX_RUG_HEIGHT_MM:
            raise ValueError(f"A rug is at most {MAX_RUG_HEIGHT_MM} mm thick.")
        return self


class AssetOut(BaseModel):
    """A saved piece's 3D look. Looks only: fit uses the piece's own sizes."""

    id: uuid.UUID
    # upload: a GLB the user had; generated: made from the piece's photo by a
    # service; built: made from the user's choices in the builder.
    source: Literal["upload", "generated", "built"]
    status: Literal["processing", "ready", "failed"]
    # True for the test service's box: never shown as a real generated model.
    test_model: bool
    front_deg: Literal[0, 90, 180, 270]
    params: BuiltParams | None
    model_bytes: int | None
    triangles: int | None
    # Why it failed, in words for the user.
    failure: str | None
    created_at: datetime
    # Set once the user turned it to face front and confirmed the sizes.
    approved_at: datetime | None


def asset_out(asset: FurnitureAsset) -> AssetOut:
    return AssetOut(
        id=asset.id,
        source=asset.source,
        status=asset.status,
        test_model=asset.provider == "fixture",
        front_deg=asset.front_deg,
        params=BuiltParams.model_validate(asset.params) if asset.params else None,
        model_bytes=asset.model_bytes,
        triangles=asset.triangles,
        failure=asset.failure,
        created_at=asset.created_at,
        approved_at=asset.approved_at,
    )


class LibraryItemOut(BaseModel):
    id: uuid.UUID
    name: str
    kind: ItemKind
    family_id: str
    finish_id: str
    color: str | None
    accent_color: str | None
    width_mm: int
    depth_mm: int
    height_mm: int
    dimension_source: DimensionSource
    created_at: datetime
    updated_at: datetime
    photo: PhotoSummary | None
    model: AssetOut | None


def out(item: LibraryItem, photo: Photo | None, asset: FurnitureAsset | None) -> LibraryItemOut:
    family = CATALOG.family(item.family_id)
    return LibraryItemOut(
        id=item.id,
        name=item.name,
        kind=family.kind if family else ItemKind.OTHER,
        family_id=item.family_id,
        finish_id=item.finish_id,
        color=item.color,
        accent_color=item.accent_color,
        width_mm=item.width_mm,
        depth_mm=item.depth_mm,
        height_mm=item.height_mm,
        dimension_source=DimensionSource(item.dimension_source),
        created_at=item.created_at,
        updated_at=item.updated_at,
        photo=summary(photo) if photo else None,
        model=asset_out(asset) if asset else None,
    )


def _fields(body: LibraryItemFields) -> dict[str, Any]:
    fields = body.model_dump()
    fields["dimension_source"] = body.dimension_source.value
    return fields


@router.get("", operation_id="listLibrary", responses=UNAUTHORIZED)
def list_library(
    user_id: uuid.UUID = Depends(current_user_id), db: Session = Depends(get_session)
) -> list[LibraryItemOut]:
    models = assets.assets_of(db, user_id)
    return [
        out(item, photo, models.get(item.id)) for item, photo in library.list_items(db, user_id)
    ]


@router.post("", operation_id="createLibraryItem", status_code=201, responses=ERRORS)
def create_library_item(
    body: LibraryItemFields,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> LibraryItemOut:
    settings: Settings = request.app.state.settings
    item = library.create_item(db, user_id, _fields(body), settings.max_library_items)
    return out(item, None, None)


@router.put("/{item_id}", operation_id="updateLibraryItem", responses=ERRORS)
def update_library_item(
    item_id: uuid.UUID,
    body: LibraryItemFields,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> LibraryItemOut:
    item = library.update_item(db, user_id, item_id, _fields(body))
    return out(item, library.photo_of(db, item.id), assets.asset_of(db, item.id))


@router.delete("/{item_id}", operation_id="deleteLibraryItem", status_code=204, responses=ERRORS)
def delete_library_item(
    item_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    library.delete_item(db, user_id, item_id)
    return Response(status_code=204)


@router.post(
    "/{item_id}/photo", operation_id="uploadLibraryPhoto", status_code=201, responses=PHOTO_ERRORS
)
async def upload_library_photo(
    item_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> PhotoSummary:
    """Replaces the piece's photo, if it had one."""
    settings: Settings = request.app.state.settings
    data, content_type = await read_upload(request)

    def save() -> PhotoSummary:
        photo = library.start_photo_upload(
            db, user_id, item_id, len(data), settings.max_photos_per_user
        )
        return store_upload(db, store_of(request), photo, data, content_type)

    return await run_in_threadpool(save)


@router.get(
    "/{item_id}/photo/image",
    operation_id="getLibraryPhotoImage",
    responses=PHOTO_ERRORS | {200: {"content": {"image/jpeg": {}}}},
    response_class=Response,
)
def library_photo_image(
    item_id: uuid.UUID,
    request: Request,
    size: Literal["full", "thumbnail"] = "full",
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    item = library.get_item(db, user_id, item_id)
    photo = library.photo_of(db, item.id)
    if photo is None:
        raise library.LibraryItemNotFound
    return image_response(store_of(request), photo, size)
