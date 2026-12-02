"""Background work for 3D models: generating one from a photo, deleting files.

Starting a generation is paid for, so that job runs once and is never retried.
Checking on it is free and is retried when the service can't be reached. The
model is checked like an upload before it is stored; a model that fails is
marked failed with the reason, never swapped for anything else.
"""

import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from roomfit.assets import keys
from roomfit.assets.glb import UnusableModel, check
from roomfit.assets.providers import AssetProvider, ProviderError
from roomfit.config import Settings
from roomfit.db.models import FurnitureAsset, Photo
from roomfit.jobs.queue import Handler, Permanent, enqueue
from roomfit.photos import keys as photo_keys
from roomfit.storage import ObjectNotFound, ObjectStore

START = "start_model_generation"
POLL = "check_model_generation"
DELETE_FILES = "delete_model_files"

# How long one check waits on the service before handing over to a later job.
POLL_WINDOW_SECONDS = 60
POLL_INTERVAL_SECONDS = 5
POLL_AGAIN_AFTER = timedelta(seconds=20)
GIVE_UP_AFTER = timedelta(minutes=30)

GENERAL_FAILURE = "The 3D model couldn't be made. Try again later."
TOO_SLOW = "The 3D service took too long. Try again later."
PHOTO_GONE = "The piece's photo was deleted before the model could be made."


def _now() -> datetime:
    return datetime.now(UTC)


def schedule_model_deletion(session: Session, asset_ids: list[uuid.UUID]) -> None:
    """Queues deletion of these models' files. Call in the transaction that deletes the rows."""
    if asset_ids:
        enqueue(session, DELETE_FILES, {"asset_ids": [str(i) for i in asset_ids]}, max_attempts=10)


def schedule_files_of(session: Session, which: Any) -> None:
    """Before deleting pieces or an account: queue deletion of their models' files."""
    ids = session.scalars(select(FurnitureAsset.id).where(which, FurnitureAsset.source != "built"))
    schedule_model_deletion(session, list(ids))


def handlers(
    session_factory: sessionmaker[Session],
    store: ObjectStore,
    provider: AssetProvider | None,
    settings: Settings,
    sleep: Callable[[float], None] = time.sleep,
) -> dict[str, Handler]:
    def processing(asset_id: uuid.UUID) -> FurnitureAsset | None:
        with session_factory() as session:
            asset = session.get(FurnitureAsset, asset_id)
            if asset is not None:
                session.expunge(asset)
        return asset if asset is not None and asset.status == "processing" else None

    def fail(asset_id: uuid.UUID, message: str) -> None:
        with session_factory() as session:
            session.execute(
                update(FurnitureAsset)
                .where(FurnitureAsset.id == asset_id, FurnitureAsset.status == "processing")
                .values(status="failed", failure=message[:200])
            )
            session.commit()

    def start(payload: dict[str, Any]) -> None:
        asset_id = uuid.UUID(payload["asset_id"])
        asset = processing(asset_id)
        if asset is None or asset.provider_task_id is not None:
            return
        if provider is None:
            raise Permanent("Making 3D models from photos is turned off.")
        with session_factory() as session:
            photo_id = session.scalar(
                select(Photo.id).where(
                    Photo.library_item_id == asset.library_item_id, Photo.status == "ready"
                )
            )
        if photo_id is None:
            raise Permanent(PHOTO_GONE)
        try:
            image = store.get(photo_keys.image_key(photo_id))
        except ObjectNotFound as error:
            raise Permanent(PHOTO_GONE) from error
        try:
            task_id = provider.start(image, "image/jpeg")
        except ProviderError as error:
            raise Permanent(str(error)) from error
        with session_factory() as session:
            session.execute(
                update(FurnitureAsset)
                .where(FurnitureAsset.id == asset_id)
                .values(provider_task_id=task_id)
            )
            enqueue(
                session,
                POLL,
                {"asset_id": str(asset_id), "deadline": (_now() + GIVE_UP_AFTER).isoformat()},
                max_attempts=8,
                run_after=_now() + POLL_AGAIN_AFTER,
            )
            session.commit()

    def poll(payload: dict[str, Any]) -> None:
        asset_id = uuid.UUID(payload["asset_id"])
        asset = processing(asset_id)
        if asset is None or asset.provider_task_id is None:
            return
        if provider is None:
            raise Permanent("Making 3D models from photos is turned off.")
        waited = 0.0
        while True:
            state = provider.poll(asset.provider_task_id, settings.max_model_bytes)
            if state.status != "pending" or waited >= POLL_WINDOW_SECONDS:
                break
            sleep(POLL_INTERVAL_SECONDS)
            waited += POLL_INTERVAL_SECONDS
        if state.status == "pending":
            if _now() > datetime.fromisoformat(payload["deadline"]):
                raise Permanent(TOO_SLOW)
            with session_factory() as session:
                enqueue(session, POLL, payload, max_attempts=8, run_after=_now() + POLL_AGAIN_AFTER)
                session.commit()
            return
        if state.status == "failed" or state.glb is None:
            raise Permanent(state.message or GENERAL_FAILURE)
        try:
            info = check(
                state.glb,
                max_bytes=settings.max_model_bytes,
                max_triangles=settings.max_model_triangles,
            )
        except UnusableModel as error:
            raise Permanent(f"The model made can't be used. {error}") from error
        store.put(keys.model_key(asset_id), state.glb, "model/gltf-binary")
        with session_factory() as session:
            updated = session.execute(
                update(FurnitureAsset)
                .where(FurnitureAsset.id == asset_id, FurnitureAsset.status == "processing")
                .values(status="ready", model_bytes=len(state.glb), triangles=info.triangles)
            ).rowcount  # type: ignore[attr-defined]
            session.commit()
        if not updated:  # replaced or deleted meanwhile
            store.delete(keys.model_key(asset_id))

    def give_up(payload: dict[str, Any], reason: str) -> None:
        message = reason.removeprefix("Permanent: ") if reason.startswith("Permanent: ") else ""
        fail(uuid.UUID(payload["asset_id"]), message or GENERAL_FAILURE)

    def delete(payload: dict[str, Any]) -> None:
        for asset_id in payload["asset_ids"]:
            store.delete(keys.model_key(uuid.UUID(asset_id)))

    return {
        START: Handler(run=start, give_up=give_up),
        POLL: Handler(run=poll, give_up=give_up),
        DELETE_FILES: Handler(run=delete),
    }
