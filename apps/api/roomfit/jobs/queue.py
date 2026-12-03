"""A durable job queue in PostgreSQL.

Workers claim a due job with `FOR UPDATE SKIP LOCKED`, so several can run at
once without taking the same job. A claim is a lease: a worker that dies
mid-job stops renewing nothing, its lease runs out, and the job is claimed
again. Failures are retried with growing delays up to a limit; then the job's
`give_up` handler runs (for a photo: mark it failed and delete the upload).
Finished jobs are pruned after a while, so the table holds recent work only.
"""

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from roomfit.db.models import Job

logger = logging.getLogger("roomfit.jobs")

LEASE = timedelta(minutes=5)
RETRY_BASE_SECONDS = 5
RETRY_MAX_SECONDS = 600
# Done jobs are only history; failed ones are kept longer to diagnose.
KEEP_DONE = timedelta(days=30)
KEEP_FAILED = timedelta(days=90)


class Permanent(Exception):
    """Retrying cannot help (for example, the file is not a photo)."""


@dataclass(frozen=True)
class Handler:
    run: Callable[[dict[str, Any]], None]
    # Called once when the job will not be tried again.
    give_up: Callable[[dict[str, Any], str], None] | None = None


def enqueue(
    session: Session,
    kind: str,
    payload: dict[str, Any],
    *,
    max_attempts: int = 5,
    run_after: datetime | None = None,
) -> uuid.UUID:
    """Adds a job inside the caller's transaction: it exists only if that commits."""
    job = Job(id=uuid.uuid4(), kind=kind, payload=payload, max_attempts=max_attempts)
    if run_after is not None:
        job.run_after = run_after
    session.add(job)
    return job.id


def _now() -> datetime:
    return datetime.now(UTC)


def claim(session_factory: sessionmaker[Session], kinds: set[str]) -> Job | None:
    now = _now()
    with session_factory() as session:
        due = (
            select(Job.id)
            .where(
                Job.kind.in_(kinds),
                or_(
                    (Job.status == "queued") & (Job.run_after <= now),
                    (Job.status == "running") & (Job.locked_until < now),
                ),
            )
            .order_by(Job.run_after)
            .limit(1)
            .with_for_update(skip_locked=True)
            .scalar_subquery()
        )
        job = session.scalars(
            update(Job)
            .where(Job.id == due)
            .values(status="running", attempts=Job.attempts + 1, locked_until=now + LEASE)
            .returning(Job)
        ).one_or_none()
        session.commit()
        if job is not None:
            session.expunge(job)
        return job


def _settle(session_factory: sessionmaker[Session], job_id: uuid.UUID, **values: Any) -> None:
    with session_factory() as session:
        session.execute(update(Job).where(Job.id == job_id).values(**values))
        session.commit()


def run_once(session_factory: sessionmaker[Session], handlers: dict[str, Handler]) -> bool:
    """Runs one due job, if any. Returns whether there was one."""
    job = claim(session_factory, set(handlers))
    if job is None:
        return False
    handler = handlers[job.kind]
    # A lease that ran out after the last attempt: the worker died; do not retry forever.
    if job.attempts > job.max_attempts:
        _give_up(session_factory, job, handler, "the worker stopped during the last attempt")
        return True
    try:
        handler.run(job.payload)
    except Exception as error:
        reason = _reason(error)
        if isinstance(error, Permanent) or job.attempts >= job.max_attempts:
            _give_up(session_factory, job, handler, reason)
        else:
            delay = min(RETRY_MAX_SECONDS, RETRY_BASE_SECONDS * 2 ** (job.attempts - 1))
            logger.warning("job %s (%s) failed, retrying: %s", job.id, job.kind, reason)
            _settle(
                session_factory,
                job.id,
                status="queued",
                locked_until=None,
                last_error=reason,
                run_after=_now() + timedelta(seconds=delay),
            )
        return True
    _settle(session_factory, job.id, status="done", locked_until=None, finished_at=_now())
    return True


def _give_up(
    session_factory: sessionmaker[Session], job: Job, handler: Handler, reason: str
) -> None:
    logger.error("job %s (%s) failed for good: %s", job.id, job.kind, reason)
    if handler.give_up is not None:
        try:
            handler.give_up(job.payload, reason)
        except Exception as error:
            reason = f"{reason}; clean-up also failed: {_reason(error)}"
    _settle(
        session_factory,
        job.id,
        status="failed",
        locked_until=None,
        last_error=reason[:300],
        finished_at=_now(),
    )


def _reason(error: Exception) -> str:
    # The type and our own message only; never file contents.
    text = str(error)[:200]
    return f"{type(error).__name__}: {text}" if text else type(error).__name__


def prune(session_factory: sessionmaker[Session]) -> int:
    """Deletes jobs that finished long ago. Returns how many."""
    now = _now()
    with session_factory() as session:
        removed = session.scalars(
            delete(Job)
            .where(
                or_(
                    (Job.status == "done") & (Job.finished_at < now - KEEP_DONE),
                    (Job.status == "failed") & (Job.finished_at < now - KEEP_FAILED),
                )
            )
            .returning(Job.id)
        ).all()
        session.commit()
    return len(removed)
