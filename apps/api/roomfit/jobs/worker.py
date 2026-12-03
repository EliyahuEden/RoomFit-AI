"""Runs background jobs: `python -m roomfit.jobs.worker`.

Run one or more alongside the API. Stopping a worker mid-job is safe: the
job's lease runs out and another worker (or this one, restarted) retries it.
"""

import logging
import signal
import threading
import time

from sqlalchemy.orm import Session, sessionmaker

from roomfit.assets import jobs as asset_jobs
from roomfit.assets.providers import build_provider as build_asset_provider
from roomfit.config import Settings, get_settings
from roomfit.db.session import make_engine, make_session_factory
from roomfit.jobs.queue import Handler, prune, run_once
from roomfit.photos import jobs as photo_jobs
from roomfit.storage import ObjectStore

logger = logging.getLogger("roomfit.jobs")
IDLE_SECONDS = 1.0
# Old finished jobs are pruned at start, then this often.
PRUNE_EVERY_SECONDS = 3600.0


def build_store(settings: Settings) -> ObjectStore:
    return ObjectStore(
        settings.storage_endpoint,
        settings.storage_bucket,
        settings.storage_access_key,
        settings.storage_secret_key.get_secret_value(),
        settings.storage_region,
    )


def all_handlers(
    session_factory: sessionmaker[Session], store: ObjectStore, settings: Settings | None = None
) -> dict[str, Handler]:
    settings = settings or get_settings()
    return {
        **photo_jobs.handlers(session_factory, store, settings.max_photo_pixels),
        **asset_jobs.handlers(session_factory, store, build_asset_provider(settings), settings),
    }


def work(
    session_factory: sessionmaker[Session],
    handlers: dict[str, Handler],
    stop: threading.Event,
) -> None:
    next_prune = 0.0
    while not stop.is_set():
        try:
            if time.monotonic() >= next_prune:
                prune(session_factory)
                next_prune = time.monotonic() + PRUNE_EVERY_SECONDS
            busy = run_once(session_factory, handlers)
        except Exception:
            # The database is unreachable, say. Wait and try again.
            logger.exception("job loop error")
            busy = False
        if not busy:
            stop.wait(IDLE_SECONDS)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    settings = get_settings()
    engine = make_engine(settings.database_url)
    store = build_store(settings)
    stop = threading.Event()
    for name in ("SIGINT", "SIGTERM"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda *_: stop.set())
    session_factory = make_session_factory(engine)
    logger.info("worker started")
    try:
        work(session_factory, all_handlers(session_factory, store, settings), stop)
    finally:
        store.close()
        engine.dispose()
        logger.info("worker stopped")


if __name__ == "__main__":
    main()
