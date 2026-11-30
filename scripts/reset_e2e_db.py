"""Create (if needed) and rebuild the throwaway end-to-end database.

It wipes data, so it refuses any database whose name does not end in "_e2e".
"""

import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import NullPool, create_engine, make_url, text

URL = os.environ["ROOMFIT_DATABASE_URL"]
url = make_url(URL)
if not (url.database or "").endswith("_e2e"):
    raise SystemExit("Refusing to reset a database whose name does not end in _e2e.")

admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", poolclass=NullPool)
with admin.connect() as connection:
    found = connection.scalar(
        text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
    )
    if not found:
        connection.execute(text(f'CREATE DATABASE "{url.database}"'))

config = Config(str(Path(__file__).resolve().parents[1] / "apps" / "api" / "alembic.ini"))
config.set_main_option("sqlalchemy.url", URL)
command.downgrade(config, "base")
command.upgrade(config, "head")
