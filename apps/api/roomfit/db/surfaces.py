"""Surface textures made from room photos. Files live in object storage."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from roomfit.db.models import Photo, RoomSurface
from roomfit.db.photos import check_access, get_photo
from roomfit.db.repository import lock_project
from roomfit.photos.cleanup import schedule_surface_deletion


class SurfaceNotFound(Exception):
    pass


class SurfaceLimitReached(Exception):
    pass


class PhotoNotReadyForSurface(Exception):
    pass


def source_photo(
    session: Session,
    user_id: uuid.UUID,
    project_id: uuid.UUID,
    photo_id: uuid.UUID,
    room_limit: int,
) -> Photo:
    """The ready photo to cut a surface from. Locks the room, so the limit holds."""
    lock_project(session, user_id, project_id, "edit")
    photo = get_photo(session, user_id, project_id, photo_id)
    if photo.status != "ready":
        raise PhotoNotReadyForSurface
    count = session.scalar(select(func.count()).where(RoomSurface.project_id == project_id)) or 0
    if count >= room_limit:
        raise SurfaceLimitReached
    return photo


def list_surfaces(session: Session, user_id: uuid.UUID, project_id: uuid.UUID) -> list[RoomSurface]:
    check_access(session, user_id, project_id, "view")
    return list(
        session.scalars(
            select(RoomSurface)
            .where(RoomSurface.project_id == project_id)
            .order_by(RoomSurface.created_at, RoomSurface.id)
        )
    )


def get_surface(
    session: Session, user_id: uuid.UUID, project_id: uuid.UUID, surface_id: uuid.UUID
) -> RoomSurface:
    check_access(session, user_id, project_id, "view")
    surface = session.scalar(
        select(RoomSurface).where(
            RoomSurface.id == surface_id, RoomSurface.project_id == project_id
        )
    )
    if surface is None:
        raise SurfaceNotFound
    return surface


def delete_surface(
    session: Session, user_id: uuid.UUID, project_id: uuid.UUID, surface_id: uuid.UUID
) -> None:
    lock_project(session, user_id, project_id, "edit")
    surface = get_surface(session, user_id, project_id, surface_id)
    schedule_surface_deletion(session, RoomSurface.id == surface.id)
    session.delete(surface)
    session.commit()
