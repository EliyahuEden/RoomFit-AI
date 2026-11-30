"""The one-off script that hands pre-sign-in rooms to an account."""

import importlib.util
import sys
import uuid
from pathlib import Path
from types import ModuleType

import pytest
from sqlalchemy import NullPool, create_engine, select
from sqlalchemy.orm import Session

from roomfit.config import LOCAL_OIDC_ISSUER
from roomfit.db import accounts, repository
from roomfit.db.models import Project, SceneRevision, User
from roomfit.geometry import SceneDocument
from tests.api.conftest import scene

SCRIPT = Path(__file__).parents[4] / "scripts" / "claim_dev_rooms.py"


def load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("claim_dev_rooms", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(monkeypatch: pytest.MonkeyPatch, email: str) -> int:
    module = load_script()
    monkeypatch.setattr(sys, "argv", ["claim_dev_rooms.py", "--email", email])
    return module.main()


def test_moves_old_rooms_and_leaves_other_peoples_alone(
    database_url: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("ROOMFIT_DATABASE_URL", database_url)
    monkeypatch.setenv("ROOMFIT_ENV", "test")
    old_user = load_script().OLD_DEV_USER
    document = SceneDocument.model_validate(scene())
    email = f"{uuid.uuid4()}@example.test"
    engine = create_engine(database_url, poolclass=NullPool)
    with Session(engine, expire_on_commit=False) as db:
        if db.get(User, old_user) is None:
            db.add(User(id=old_user))
        stranger = uuid.uuid4()
        db.add(User(id=stranger))
        db.commit()
        old = repository.create_project(db, old_user, "Made before sign-in", document, 100)
        theirs = repository.create_project(db, stranger, "Somebody else's", document, 100)
        owner = accounts.user_for_identity(db, LOCAL_OIDC_ISSUER, str(uuid.uuid4()), email)

    assert run(monkeypatch, email) == 0

    assert "Made before sign-in" in capsys.readouterr().out
    with Session(engine) as db:
        assert db.get(Project, old.id).owner_id == owner
        assert db.get(Project, theirs.id).owner_id == stranger
        authors = db.scalars(
            select(SceneRevision.created_by).where(SceneRevision.project_id == old.id)
        )
        assert set(authors) == {owner}


def test_needs_an_account_that_has_signed_in(
    database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ROOMFIT_DATABASE_URL", database_url)

    assert run(monkeypatch, "nobody@example.test") == 1


@pytest.mark.parametrize(
    "setting",
    [("ROOMFIT_ENV", "production"), ("ROOMFIT_OIDC_ISSUER", "https://login.example.com")],
)
def test_refuses_outside_the_local_setup(
    monkeypatch: pytest.MonkeyPatch, setting: tuple[str, str]
) -> None:
    monkeypatch.setenv(*setting)

    assert run(monkeypatch, "ana@example.test") == 1
