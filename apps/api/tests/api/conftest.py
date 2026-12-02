"""API tests run against real PostgreSQL, using the real migrations.

They fail, rather than skip, when the database is unavailable: a silently skipped
persistence suite looks the same as a passing one.
"""

import os
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.dialects.postgresql import insert

from roomfit.auth import current_user_id
from roomfit.config import LOCAL_DATABASE_URL, Settings
from roomfit.db.models import User
from roomfit.main import create_app

TEST_URL = os.environ.get(
    "ROOMFIT_TEST_DATABASE_URL", LOCAL_DATABASE_URL.rsplit("/", 1)[0] + "/roomfit_test"
)


@pytest.fixture(scope="session")
def database_url() -> str:
    url = make_url(TEST_URL)
    # This database gets wiped; refuse anything not clearly meant for tests.
    assert url.database and url.database.endswith("_test"), "test database must end in _test"
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        exists = connection.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
        )
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{url.database}"'))
    admin.dispose()

    config = Config(str(Path(__file__).parents[2] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", TEST_URL)
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    return TEST_URL


ORIGIN = "http://testserver"
TEST_BUCKET = "roomfit-photos-test"


@pytest.fixture
def make_client(database_url: str) -> Iterator[Callable[..., TestClient]]:
    clients: list[TestClient] = []

    def build(user_id: uuid.UUID | None = None, **overrides: object) -> TestClient:
        options: dict[str, object] = {
            "env": "test",
            "database_url": database_url,
            "allowed_hosts": ["testserver"],
            "public_url": ORIGIN,
            # Its own bucket, so development photos are never touched.
            "storage_bucket": TEST_BUCKET,
            **overrides,
        }
        app = create_app(Settings(**options))  # type: ignore[arg-type]
        if user_id:
            # Skips sign-in for tests about other things; test_auth.py covers sign-in.
            with app.state.session_factory() as session:
                session.execute(insert(User).values(id=user_id).on_conflict_do_nothing())
                session.commit()
            app.dependency_overrides[current_user_id] = lambda: user_id
        # Browsers send Origin on every state-changing request.
        client = TestClient(app, headers={"origin": ORIGIN})
        clients.append(client)
        return client

    yield build
    for client in clients:
        client.close()
        client.app.state.object_store.close()  # type: ignore[attr-defined]
        client.app.state.engine.dispose()  # type: ignore[attr-defined]


@pytest.fixture
def client(make_client: Callable[..., TestClient]) -> TestClient:
    return make_client(uuid.uuid4())


def scene(*items: dict, unit: str = "cm") -> dict:
    corners = [(0, 0), (4000, 0), (4000, 3000), (0, 3000)]
    return {
        "schema_version": 3,
        "display_unit": unit,
        "room": {
            "vertices": [{"x_mm": x, "y_mm": y} for x, y in corners],
            "ceiling_height_mm": 2600,
            "openings": [],
            "features_confirmed": False,
            "size_estimated": False,
            "geometry_status": None,
            "look": None,
        },
        "items": list(items),
        "obstacles": [],
        "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100},
        "budget": None,
    }


def desk(item_id: str = "desk", **overrides: object) -> dict:
    return {
        "id": item_id,
        "name": "Desk",
        "kind": "desk",
        "width_mm": 1400,
        "depth_mm": 700,
        "height_mm": 750,
        "x_mm": 701,
        "y_mm": 351,
        "rotation_deg": 0,
        "dimension_source": "user_confirmed",
        "elevation_mm": 0,
        "access": [],
        "locked": False,
        "appearance": None,
        "shopping": None,
        **overrides,
    }


def create(client: TestClient, name: str = "Bedroom", body: dict | None = None) -> dict:
    response = client.post("/api/v1/projects", json={"name": name, "scene": body or scene()})
    assert response.status_code == 201, response.text
    return response.json()
