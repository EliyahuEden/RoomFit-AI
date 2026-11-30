import uuid

from fastapi.testclient import TestClient
from sqlalchemy import event

from roomfit.db import repository
from roomfit.geometry import SceneDocument
from tests.api.conftest import create, desk, scene


def test_save_reports_its_own_revision_even_if_another_save_lands_at_once(
    client: TestClient,
) -> None:
    """If a save reported a newer revision than it wrote, the client's next save
    would pass the revision guard and silently overwrite the other writer."""
    project = create(client)
    project_id = uuid.UUID(project["id"])
    factory = client.app.state.session_factory  # type: ignore[attr-defined]
    with factory() as session:
        owner = session.get(repository.Project, project_id).owner_id

    def other_writer(_: object) -> None:
        with factory() as other:
            repository.save_scene(
                other, owner, project_id, 2, SceneDocument.model_validate(scene(desk("other")))
            )

    with factory() as session:
        # Runs in the gap between our commit and whatever save_scene does next.
        event.listen(session, "after_commit", other_writer, once=True)
        saved = repository.save_scene(
            session, owner, project_id, 1, SceneDocument.model_validate(scene(desk("mine")))
        )
        assert saved.current_revision == 2
