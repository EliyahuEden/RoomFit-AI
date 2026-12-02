"""3D looks for saved pieces: upload a GLB, build one, or generate one from the
piece's photo. Only the piece's owner can do any of it, or load the model.

A model changes how a piece looks, never what fits: the approval step is where
the user confirms the piece's real width, depth and height.
"""

import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from roomfit.api.library_routes import AssetOut, LibraryItemOut, asset_out, out
from roomfit.api.photo_routes import StorageUnavailable, store_of
from roomfit.api.routes import NOT_FOUND, UNAUTHORIZED
from roomfit.api.schemas import ErrorResponse
from roomfit.assets import keys
from roomfit.assets.glb import check
from roomfit.assets.providers import why_off
from roomfit.auth import current_user_id
from roomfit.config import Settings
from roomfit.db import assets, library
from roomfit.db.session import get_session
from roomfit.geometry.models import BuiltParams, FootprintLength, HeightLength
from roomfit.storage import StorageError

router = APIRouter(prefix="/api/v1")
UPLOAD_PATH = r"^/api/v1/library/[^/]+/model/glb$"
MODEL_TYPES = {"model/gltf-binary", "application/octet-stream"}
ERRORS: dict[int | str, dict[str, Any]] = (
    UNAUTHORIZED
    | NOT_FOUND
    | {
        409: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        415: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    }
)


class ModelTooLarge(Exception):
    pass


class NotAModel(Exception):
    pass


class GenerationOff(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class Generation(BaseModel):
    """Whether a model can be made from a photo, and why not. Shown before asking."""

    available: bool
    # Why it is off, in words for the user.
    reason: str | None
    # The test service: its models are a plain box, labelled as a test.
    test_models: bool
    used_this_month: int
    allowed_per_month: int


class Approval(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front_deg: Literal[0, 90, 180, 270]
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength


def _settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


@router.get("/models/generation", operation_id="getModelGeneration", responses=UNAUTHORIZED)
def generation(
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Generation:
    settings = _settings(request)
    reason = why_off(settings)
    return Generation(
        available=reason is None,
        reason=reason,
        test_models=settings.asset_provider == "fixture" and reason is None,
        used_this_month=assets.user_generations_this_month(db, user_id),
        allowed_per_month=settings.asset_user_monthly,
    )


@router.get("/library/{item_id}/model", operation_id="getLibraryModel", responses=ERRORS)
def get_model(
    item_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> AssetOut:
    return asset_out(assets.get_for_item(db, user_id, item_id))


@router.post(
    "/library/{item_id}/model/glb",
    operation_id="uploadLibraryModel",
    status_code=201,
    responses=ERRORS,
)
async def upload_model(
    item_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> AssetOut:
    """The raw .glb file as the body (Content-Type model/gltf-binary). Replaces any model."""
    settings = _settings(request)
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    data = await request.body()
    if len(data) > settings.max_model_bytes:
        raise ModelTooLarge
    if content_type not in MODEL_TYPES:
        raise NotAModel
    info = check(
        data, max_bytes=settings.max_model_bytes, max_triangles=settings.max_model_triangles
    )
    store = store_of(request)

    def save() -> AssetOut:
        asset = assets.start_new(
            db,
            user_id,
            item_id,
            source="upload",
            status="ready",
            model_bytes=len(data),
            triangles=info.triangles,
        )
        try:
            store.put(keys.model_key(asset.id), data, "model/gltf-binary")
        except StorageError as error:
            db.rollback()
            raise StorageUnavailable from error
        try:
            db.commit()
        except Exception:
            store.delete(keys.model_key(asset.id))
            raise
        db.refresh(asset)
        return asset_out(asset)

    return await run_in_threadpool(save)


@router.post(
    "/library/{item_id}/model/built",
    operation_id="buildLibraryModel",
    status_code=201,
    responses=ERRORS,
)
def build_model(
    item_id: uuid.UUID,
    body: BuiltParams,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> AssetOut:
    """A model from the builder's choices. Replaces any model."""
    asset = assets.start_new(
        db, user_id, item_id, source="built", status="ready", params=body.model_dump()
    )
    db.commit()
    db.refresh(asset)
    return asset_out(asset)


@router.post(
    "/library/{item_id}/model/generate",
    operation_id="generateLibraryModel",
    status_code=202,
    responses=ERRORS,
)
def generate_model(
    item_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> AssetOut:
    """Makes a model from the piece's photo with the paid service, within the caps."""
    settings = _settings(request)
    reason = why_off(settings)
    if reason is not None:
        raise GenerationOff(reason)
    asset = assets.start_generation(
        db,
        user_id,
        item_id,
        provider=settings.asset_provider,
        cost_cents=0 if settings.asset_provider == "fixture" else settings.asset_cost_cents,
        monthly_cap_cents=settings.asset_monthly_cap_cents
        if settings.asset_provider != "fixture"
        else 10**9,
        user_monthly=settings.asset_user_monthly,
    )
    return asset_out(asset)


@router.put(
    "/library/{item_id}/model/approval", operation_id="approveLibraryModel", responses=ERRORS
)
def approve_model(
    item_id: uuid.UUID,
    body: Approval,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> LibraryItemOut:
    """Sets which way is front and the piece's measured size; the piece is then user-confirmed."""
    asset, item = assets.approve(
        db,
        user_id,
        item_id,
        front_deg=body.front_deg,
        width_mm=body.width_mm,
        depth_mm=body.depth_mm,
        height_mm=body.height_mm,
    )
    return out(item, library.photo_of(db, item.id), asset)


@router.delete(
    "/library/{item_id}/model", operation_id="deleteLibraryModel", status_code=204, responses=ERRORS
)
def delete_model(
    item_id: uuid.UUID,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    assets.remove(db, user_id, item_id)
    return Response(status_code=204)


@router.get(
    "/models/{asset_id}/file",
    operation_id="getModelFile",
    responses=ERRORS | {200: {"content": {"model/gltf-binary": {}}}},
    response_class=Response,
)
def model_file(
    asset_id: uuid.UUID,
    request: Request,
    user_id: uuid.UUID = Depends(current_user_id),
    db: Session = Depends(get_session),
) -> Response:
    asset = assets.get_owned(db, user_id, asset_id)
    if asset.status != "ready" or asset.source == "built":
        raise assets.AssetNotReady
    try:
        data = store_of(request).get(keys.model_key(asset.id))
    except StorageError as error:
        raise StorageUnavailable from error
    return Response(data, media_type="model/gltf-binary")
