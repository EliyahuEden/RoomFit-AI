"""Deleting a photo, room or account also deletes the photo files, through a job.

Surfaces made from a photo go with it, so their files are queued here too.

The job is added in the same transaction as the deletion, so the files go if
and only if the rows do. Jobs have no foreign keys and outlive the rows.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from roomfit.db.models import Photo, RoomSurface
from roomfit.jobs.queue import enqueue

DELETE_FILES = "delete_photo_files"
DELETE_SURFACES = "delete_surface_files"
BATCH = 200


def schedule_file_deletion(session: Session, which: ColumnElement[bool]) -> int:
    """Queues deletion of the files of every photo matching `which`. Call before deleting rows."""
    ids = [str(i) for i in session.scalars(select(Photo.id).where(which))]
    for start in range(0, len(ids), BATCH):
        enqueue(session, DELETE_FILES, {"photo_ids": ids[start : start + BATCH]}, max_attempts=10)
    schedule_surface_deletion(
        session, RoomSurface.photo_id.in_(select(Photo.id).where(which).scalar_subquery())
    )
    return len(ids)


def schedule_surface_deletion(session: Session, which: ColumnElement[bool]) -> int:
    """Queues deletion of the files of every surface matching `which`."""
    ids = [str(i) for i in session.scalars(select(RoomSurface.id).where(which))]
    for start in range(0, len(ids), BATCH):
        enqueue(
            session, DELETE_SURFACES, {"surface_ids": ids[start : start + BATCH]}, max_attempts=10
        )
    return len(ids)
