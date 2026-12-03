"""The durable job queue: retries with backoff, gives up once, survives a worker dying."""

from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, sessionmaker

from roomfit.db.models import Job
from roomfit.jobs.queue import Handler, Permanent, claim, enqueue, prune, run_once


@pytest.fixture
def factory(make_client: Callable[..., TestClient]) -> Iterator[sessionmaker[Session]]:
    session_factory: sessionmaker[Session] = make_client().app.state.session_factory  # type: ignore[attr-defined]
    with session_factory() as db:
        db.execute(delete(Job))
        db.commit()
    yield session_factory


def add(factory: sessionmaker[Session], kind: str = "test", **options: Any) -> None:
    with factory() as db:
        enqueue(db, kind, {"n": 1}, **options)
        db.commit()


def job(factory: sessionmaker[Session]) -> Job:
    with factory() as db:
        return db.scalars(select(Job)).one()


def make_due(factory: sessionmaker[Session]) -> None:
    with factory() as db:
        db.execute(update(Job).values(run_after=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()


class Recorder:
    def __init__(self, failures: int = 0, error: Exception | None = None) -> None:
        self.calls = 0
        self.failures = failures
        self.error = error or RuntimeError("storage hiccup")
        self.gave_up: list[str] = []

    def handler(self) -> dict[str, Handler]:
        def run(payload: dict[str, Any]) -> None:
            self.calls += 1
            if self.calls <= self.failures:
                raise self.error

        return {"test": Handler(run=run, give_up=lambda p, reason: self.gave_up.append(reason))}


def test_a_job_runs_once_and_is_marked_done(factory: sessionmaker[Session]) -> None:
    add(factory)
    worker = Recorder()

    assert run_once(factory, worker.handler())
    assert not run_once(factory, worker.handler())

    assert worker.calls == 1
    finished = job(factory)
    assert (finished.status, finished.attempts, finished.locked_until) == ("done", 1, None)


def test_failures_are_retried_later_with_growing_delays(factory: sessionmaker[Session]) -> None:
    add(factory)
    worker = Recorder(failures=2)

    run_once(factory, worker.handler())
    first = job(factory)
    assert first.status == "queued" and "storage hiccup" in (first.last_error or "")
    # Not due yet, so nothing runs.
    assert not run_once(factory, worker.handler())
    make_due(factory)
    run_once(factory, worker.handler())
    second = job(factory)
    first_wait = first.run_after - first.created_at
    second_wait = second.run_after - first.run_after
    assert second_wait > first_wait
    make_due(factory)
    run_once(factory, worker.handler())

    assert (job(factory).status, worker.calls, worker.gave_up) == ("done", 3, [])


def test_after_the_last_attempt_it_gives_up_exactly_once(factory: sessionmaker[Session]) -> None:
    add(factory, max_attempts=2)
    worker = Recorder(failures=99)

    for _ in range(4):
        make_due(factory)
        run_once(factory, worker.handler())

    assert worker.calls == 2 and len(worker.gave_up) == 1
    assert (job(factory).status, job(factory).attempts) == ("failed", 2)


def test_a_permanent_failure_is_not_retried(factory: sessionmaker[Session]) -> None:
    add(factory)
    worker = Recorder(failures=1, error=Permanent("not a photo"))

    run_once(factory, worker.handler())

    assert worker.calls == 1 and worker.gave_up == ["Permanent: not a photo"]
    assert job(factory).status == "failed"


def test_a_claimed_job_is_not_taken_again_until_its_lease_runs_out(
    factory: sessionmaker[Session],
) -> None:
    add(factory)
    claimed = claim(factory, {"test"})  # a worker that then dies
    assert claimed is not None
    assert claim(factory, {"test"}) is None

    with factory() as db:
        db.execute(update(Job).values(locked_until=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    worker = Recorder()

    assert run_once(factory, worker.handler())
    assert worker.calls == 1 and job(factory).attempts == 2 and job(factory).status == "done"


def test_a_worker_dying_on_the_last_attempt_ends_in_giving_up(
    factory: sessionmaker[Session],
) -> None:
    add(factory, max_attempts=1)
    claim(factory, {"test"})
    with factory() as db:
        db.execute(update(Job).values(locked_until=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    worker = Recorder()

    run_once(factory, worker.handler())

    assert worker.calls == 0 and len(worker.gave_up) == 1
    assert job(factory).status == "failed"


def test_jobs_wait_until_their_transaction_commits(factory: sessionmaker[Session]) -> None:
    with factory() as db:
        enqueue(db, "test", {"n": 1})
        db.rollback()

    assert not run_once(factory, Recorder().handler())


def test_workers_only_take_kinds_they_know(factory: sessionmaker[Session]) -> None:
    add(factory, kind="something_else")

    assert not run_once(factory, Recorder().handler())
    assert job(factory).status == "queued"


def test_old_finished_jobs_are_pruned_and_recent_or_open_ones_kept(
    factory: sessionmaker[Session],
) -> None:
    now = datetime.now(UTC)
    rows = {
        "old done": ("done", now - timedelta(days=31)),
        "recent done": ("done", now - timedelta(days=29)),
        "old failed": ("failed", now - timedelta(days=91)),
        "recent failed": ("failed", now - timedelta(days=60)),
        "queued": ("queued", None),
        "running": ("running", None),
    }
    with factory() as db:
        for kind, (status, finished) in rows.items():
            db.add(Job(kind=kind, payload={}, status=status, finished_at=finished))
        db.commit()

    assert prune(factory) == 2

    with factory() as db:
        left = set(db.scalars(select(Job.kind)))
    assert left == {"recent done", "recent failed", "queued", "running"}
