"""Room photos in the database. Files live in object storage (roomfit/storage.py)."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.db.models import Photo, Project
from roomfit.db.repository import Access, ProjectNotFound, allowed, lock_project
from roomfit.jobs.queue import enqueue
from roomfit.photos.cleanup import schedule_file_deletion
from roomfit.photos.jobs import COPY, PROCESS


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
    lock_project(session, owner_id, project_id, "edit")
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


def copy_into(
    session: Session,
    owner_id: uuid.UUID,
    source_project: uuid.UUID,
    target_project: uuid.UUID,
    user_limit: int,
) -> int:
    """Copies a room's ready photos to its duplicate, as far as the account limit
    allows. Rows now, files by a job. Uncommitted. Returns how many."""
    ready = list(
        session.scalars(
            select(Photo)
            .where(Photo.project_id == source_project, Photo.status == "ready")
            .order_by(Photo.created_at, Photo.id)
        )
    )
    in_account = session.scalar(select(func.count()).where(Photo.owner_id == owner_id)) or 0
    copied = ready[: max(0, user_limit - in_account)]
    for source in copied:
        photo = Photo(
            id=uuid.uuid4(),
            project_id=target_project,
            owner_id=owner_id,
            status="processing",
            upload_bytes=source.upload_bytes,
            width=source.width,
            height=source.height,
            notes=list(source.notes),
            colours=list(source.colours),
            walls=list(source.walls),
        )
        session.add(photo)
        enqueue(session, COPY, {"source_id": str(source.id), "photo_id": str(photo.id)})
    return len(copied)


def list_photos(session: Session, owner_id: uuid.UUID, project_id: uuid.UUID) -> list[Photo]:
    check_access(session, owner_id, project_id, "view")
    return list(
        session.scalars(
            select(Photo).where(Photo.project_id == project_id).order_by(Photo.created_at, Photo.id)
        )
    )


def get_photo(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, photo_id: uuid.UUID
) -> Photo:
    check_access(session, owner_id, project_id, "view")
    photo = session.scalar(
        select(Photo).where(Photo.id == photo_id, Photo.project_id == project_id)
    )
    if photo is None:
        raise PhotoNotFound
    return photo


def set_walls(
    session: Session,
    owner_id: uuid.UUID,
    project_id: uuid.UUID,
    photo_id: uuid.UUID,
    walls: list[int],
) -> Photo:
    """Records which walls the photo shows."""
    lock_project(session, owner_id, project_id, "edit")
    photo = get_photo(session, owner_id, project_id, photo_id)
    photo.walls = sorted(set(walls))
    session.commit()
    session.refresh(photo)
    return photo


def delete_photo(
    session: Session, owner_id: uuid.UUID, project_id: uuid.UUID, photo_id: uuid.UUID
) -> None:
    check_access(session, owner_id, project_id, "edit")
    photo = get_photo(session, owner_id, project_id, photo_id)
    schedule_file_deletion(session, Photo.id == photo.id)
    session.delete(photo)
    session.commit()


def check_access(session: Session, user_id: uuid.UUID, project_id: uuid.UUID, need: Access) -> None:
    found = session.scalar(
        select(Project.id).where(Project.id == project_id, allowed(user_id, need))
    )
    if found is None:
        raise ProjectNotFound
