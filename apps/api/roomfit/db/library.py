"""The user's furniture library: saved pieces, each with at most one photo."""

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.assets.jobs import schedule_files_of
from roomfit.db.models import FurnitureAsset, LibraryItem, Photo
from roomfit.jobs.queue import enqueue
from roomfit.photos.cleanup import schedule_file_deletion
from roomfit.photos.jobs import PROCESS


class LibraryItemNotFound(Exception):
    pass


class LibraryFull(Exception):
    pass


def list_items(session: Session, owner_id: uuid.UUID) -> list[tuple[LibraryItem, Photo | None]]:
    rows = session.execute(
        select(LibraryItem, Photo)
        .outerjoin(Photo, Photo.library_item_id == LibraryItem.id)
        .where(LibraryItem.owner_id == owner_id)
        .order_by(LibraryItem.created_at.desc(), LibraryItem.id)
    )
    return [(item, photo) for item, photo in rows]


def get_item(
    session: Session, owner_id: uuid.UUID, item_id: uuid.UUID, *, lock: bool = False
) -> LibraryItem:
    query = select(LibraryItem).where(LibraryItem.id == item_id, LibraryItem.owner_id == owner_id)
    if lock:
        query = query.with_for_update()
    item = session.scalar(query)
    if item is None:
        raise LibraryItemNotFound
    return item


def photo_of(session: Session, item_id: uuid.UUID) -> Photo | None:
    return session.scalar(select(Photo).where(Photo.library_item_id == item_id))


def create_item(
    session: Session, owner_id: uuid.UUID, fields: dict[str, Any], limit: int
) -> LibraryItem:
    # Serialises one user's creations, so the limit holds under concurrent requests.
    session.execute(select(func.pg_advisory_xact_lock(_lock_key(owner_id))))
    count = session.scalar(select(func.count()).where(LibraryItem.owner_id == owner_id)) or 0
    if count >= limit:
        raise LibraryFull
    item = LibraryItem(id=uuid.uuid4(), owner_id=owner_id, **fields)
    session.add(item)
    session.commit()
    session.refresh(item)
    return item


def update_item(
    session: Session, owner_id: uuid.UUID, item_id: uuid.UUID, fields: dict[str, Any]
) -> LibraryItem:
    item = get_item(session, owner_id, item_id, lock=True)
    for name, value in fields.items():
        setattr(item, name, value)
    item.updated_at = func.now()
    session.commit()
    session.refresh(item)
    return item


def delete_item(session: Session, owner_id: uuid.UUID, item_id: uuid.UUID) -> None:
    item = get_item(session, owner_id, item_id, lock=True)
    schedule_file_deletion(session, Photo.library_item_id == item.id)
    schedule_files_of(session, FurnitureAsset.library_item_id == item.id)
    session.delete(item)
    session.commit()


def start_photo_upload(
    session: Session, owner_id: uuid.UUID, item_id: uuid.UUID, size: int, user_limit: int
) -> Photo:
    """Replaces the item's photo. Uncommitted: the caller stores the file, then commits."""
    item = get_item(session, owner_id, item_id, lock=True)
    old = photo_of(session, item.id)
    if old is not None:
        schedule_file_deletion(session, Photo.id == old.id)
        session.delete(old)
        session.flush()
    in_account = session.scalar(select(func.count()).where(Photo.owner_id == owner_id)) or 0
    if in_account >= user_limit:
        raise LibraryFull
    photo = Photo(
        id=uuid.uuid4(),
        library_item_id=item.id,
        owner_id=owner_id,
        status="processing",
        upload_bytes=size,
        notes=[],
        colours=[],
    )
    session.add(photo)
    enqueue(session, PROCESS, {"photo_id": str(photo.id)})
    return photo


def _lock_key(owner_id: uuid.UUID) -> int:
    # Advisory locks take a signed 64-bit key.
    return int.from_bytes(owner_id.bytes[:8], "big", signed=True)
