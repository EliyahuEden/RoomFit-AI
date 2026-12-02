"""Recording unexpected errors without anything from the request."""

import logging
import traceback
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session, sessionmaker

from roomfit.db.models import ErrorEvent

logger = logging.getLogger("roomfit")
KEEP = timedelta(days=30)


def where(error: BaseException) -> str | None:
    """The innermost frame in RoomFit's own code, as file:line."""
    found = None
    for frame in traceback.extract_tb(error.__traceback__):
        path = frame.filename.replace(chr(92), "/")
        if "/roomfit/" in path:
            found = f"{path.rsplit('/roomfit/', 1)[1]}:{frame.lineno}"
    return found


def record(
    session_factory: sessionmaker[Session], method: str, route: str, error: BaseException
) -> None:
    try:
        with session_factory() as session:
            session.add(
                ErrorEvent(
                    method=method[:10],
                    route=route[:200],
                    error_type=type(error).__name__[:120],
                    location=where(error),
                )
            )
            # Old events are dropped as new ones arrive.
            session.execute(
                delete(ErrorEvent).where(ErrorEvent.occurred_at < datetime.now(UTC) - KEEP)
            )
            session.commit()
    except Exception:
        # Recording must never turn one failure into two.
        logger.exception("could not record an error event")
