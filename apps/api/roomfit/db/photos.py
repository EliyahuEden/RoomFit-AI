"""Room photos in the database. Files live in object storage (roomfit/storage.py)."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.db.models import Photo, Project
from roomfit.db.repository import ProjectNotFound, lock_project
from roomfit.jobs.queue import enqueue
from roomfit.photos.cleanup import schedule_file_deletion
from roomfit.photos.jobs import PROCESS


class PhotoNotFound(Exception):
    pass


class PhotoLimitReached(Exception):
    pass


def start_upload(
    session: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    size: int,
    room_limit: int,
    user_limit: int,
) -> Photo:
    """Adds the row and its processing job, uncommitted. The caller stores the file,
    then commits; the project stays locked until then, so the limit holds."""
    lock_project(session, owner_id, project_id)
    in_room = session.scalar(select(func.count()).where(Photo.project_id == project_id)) or 0
    # Two uploads to different rooms can race past the account limit by one; the
    # room limit, under the room's lock, is exact.
    in_account = session.scalar(select(func.count()).where(Photo.owner_id == owner_id)) or 0
    if in_room >= room_limit or in_account >= user_limit:
        raise PhotoLimitReached
    photo = Photo(
        id=uuid.uuid4(),
        project_id=project_id,
        owner_id=owner_id,
        status="processing",
        upload_bytes=size,
        notes=[],
        colours=[],
    )
    session.add(photo)
    enqueue(session, PROCESS, {"photo_id": str(photo.id)})
    return photo


def list_photos(session: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> list[Photo]:
    _check_owner(session, owner_id, project_id)
    return list(
        session.scalars(
            select(Photo)
            .where(Photo.project_id == project_id, Photo.owner_id == owner_id)
            .order_by(Photo.created_at, Photo.id)
        )
    )


def get_photo(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, photo_id: uuid.UUID
) -> Photo:
    photo = session.scalar(
        select(Photo).where(
            Photo.id == photo_id, Photo.project_id == project_id, Photo.owner_id == owner_id
        )
    )
    if photo is None:
        raise PhotoNotFound
    return photo


def delete_photo(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, photo_id: uuid.UUID
) -> None:
    photo = get_photo(session, owner_id, project_id, photo_id)
    schedule_file_deletion(session, Photo.id == photo.id)
    session.delete(photo)
    session.commit()


def _check_owner(session: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> None:
    owned = session.scalar(
        select(Project.id).where(Project.id == project_id, Project.owner_id == owner_id)
    )
    if owned is None:
        raise ProjectNotFound
