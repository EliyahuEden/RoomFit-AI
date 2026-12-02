"""Background work for photos: cleaning uploads and deleting files."""

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from roomfit.db.models import Photo
from roomfit.jobs.queue import Handler, Permanent
from roomfit.photos import keys
from roomfit.photos.cleanup import DELETE_FILES, DELETE_SURFACES
from roomfit.photos.processing import MAX_PIXELS, UnusablePhoto, clean
from roomfit.storage import ObjectNotFound, ObjectStore

PROCESS = "process_photo"
COPY = "copy_photo"
SOURCE_GONE = "The original photo was deleted before it could be copied."

GENERIC_FAILURE = "This photo couldn't be processed. Try uploading it again."


def handlers(
    session_factory: sessionmaker[Session], store: ObjectStore, max_pixels: int = MAX_PIXELS
) -> dict[str, Handler]:
    def delete_files(photo_id: uuid.UUID) -> None:
        for key in keys.all_keys(photo_id):
            store.delete(key)

    def process(payload: dict[str, Any]) -> None:
        photo_id = uuid.UUID(payload["photo_id"])
        with session_factory() as session:
            status = session.scalar(select(Photo.status).where(Photo.id == photo_id))
        if status is None:  # deleted meanwhile
            delete_files(photo_id)
            return
        if status != "processing":
            return
        try:
            upload = store.get(keys.upload_key(photo_id))
        except ObjectNotFound as error:
            raise Permanent(GENERIC_FAILURE) from error
        try:
            result = clean(upload, max_pixels)
        except UnusablePhoto as error:
            raise Permanent(str(error)) from error
        store.put(keys.image_key(photo_id), result.image, "image/jpeg")
        store.put(keys.thumbnail_key(photo_id), result.thumbnail, "image/jpeg")
        with session_factory() as session:
            updated = session.execute(
                update(Photo)
                .where(Photo.id == photo_id, Photo.status == "processing")
                .values(
                    status="ready",
                    width=result.width,
                    height=result.height,
                    notes=result.notes,
                    colours=result.colours,
                    processed_at=datetime.now(UTC),
                )
            ).rowcount  # type: ignore[attr-defined]
            session.commit()
        if updated:
            # The original, with its metadata, is not kept.
            store.delete(keys.upload_key(photo_id))
        else:  # deleted while it was being processed
            delete_files(photo_id)

    def give_up(payload: dict[str, Any], reason: str) -> None:
        photo_id = uuid.UUID(payload["photo_id"])
        message = reason.removeprefix("Permanent: ") if reason.startswith("Permanent: ") else ""
        with session_factory() as session:
            session.execute(
                update(Photo)
                .where(Photo.id == photo_id, Photo.status == "processing")
                .values(status="failed", failure=(message or GENERIC_FAILURE)[:200])
            )
            session.commit()
        store.delete(keys.upload_key(photo_id))

    def copy(payload: dict[str, Any]) -> None:
        source, photo_id = uuid.UUID(payload["source_id"]), uuid.UUID(payload["photo_id"])
        with session_factory() as session:
            status = session.scalar(select(Photo.status).where(Photo.id == photo_id))
        if status is None:
            delete_files(photo_id)
            return
        if status != "processing":
            return
        try:
            image = store.get(keys.image_key(source))
            thumbnail = store.get(keys.thumbnail_key(source))
        except ObjectNotFound as error:
            raise Permanent(SOURCE_GONE) from error
        store.put(keys.image_key(photo_id), image, "image/jpeg")
        store.put(keys.thumbnail_key(photo_id), thumbnail, "image/jpeg")
        with session_factory() as session:
            updated = session.execute(
                update(Photo)
                .where(Photo.id == photo_id, Photo.status == "processing")
                .values(status="ready", processed_at=datetime.now(UTC))
            ).rowcount  # type: ignore[attr-defined]
            session.commit()
        if not updated:
            delete_files(photo_id)

    def give_up_copy(payload: dict[str, Any], reason: str) -> None:
        photo_id = uuid.UUID(payload["photo_id"])
        message = reason.removeprefix("Permanent: ") if reason.startswith("Permanent: ") else ""
        with session_factory() as session:
            session.execute(
                update(Photo)
                .where(Photo.id == photo_id, Photo.status == "processing")
                .values(status="failed", failure=(message or GENERIC_FAILURE)[:200])
            )
            session.commit()
        delete_files(photo_id)

    def delete(payload: dict[str, Any]) -> None:
        for photo_id in payload["photo_ids"]:
            delete_files(uuid.UUID(photo_id))

    def delete_surfaces(payload: dict[str, Any]) -> None:
        for surface_id in payload["surface_ids"]:
            store.delete(keys.surface_key(uuid.UUID(surface_id)))

    return {
        PROCESS: Handler(run=process, give_up=give_up),
        COPY: Handler(run=copy, give_up=give_up_copy),
        DELETE_FILES: Handler(run=delete),
        DELETE_SURFACES: Handler(run=delete_surfaces),
    }
