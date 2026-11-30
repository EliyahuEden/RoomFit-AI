import uuid
from copy import deepcopy

from fastapi.testclient import TestClient
from sqlalchemy import select, update

from roomfit.db.models import SceneRevision
from tests.api.conftest import create, desk, scene


def stored_documents(client: TestClient, project_id: str) -> dict[int, dict]:
    with client.app.state.session_factory() as session:  # type: ignore[attr-defined]
        query = select(SceneRevision).where(SceneRevision.project_id == uuid.UUID(project_id))
        return {row.revision: row.document for row in session.scalars(query)}


def version_1_document() -> dict:
    """The shape Milestone A actually stored."""
    document = scene(desk())
    document["schema_version"] = 1
    del document["obstacles"], document["rules"]
    del document["room"]["openings"], document["room"]["features_confirmed"]
    for key in ("elevation_mm", "access", "locked"):
        del document["items"][0][key]
    return document


def plant_version_1(client: TestClient) -> tuple[str, dict]:
    project = create(client)
    old = version_1_document()
    with client.app.state.session_factory() as session:  # type: ignore[attr-defined]
        session.execute(
            update(SceneRevision)
            .where(SceneRevision.project_id == uuid.UUID(project["id"]))
            .values(schema_version=1, document=old)
        )
        session.commit()
    return project["id"], old


def test_a_stored_version_1_room_opens_upgraded_without_being_rewritten(
    client: TestClient,
) -> None:
    project_id, old = plant_version_1(client)

    response = client.get(f"/api/v1/projects/{project_id}")

    assert response.status_code == 200, response.text
    loaded = response.json()
    assert loaded["scene"]["schema_version"] == 3
    assert loaded["scene"]["items"][0]["x_mm"] == old["items"][0]["x_mm"]
    assert loaded["scene"]["room"]["features_confirmed"] is False
    assert loaded["report"]["status"] == "partially_verified"
    assert stored_documents(client, project_id)[1] == old


def test_saving_an_upgraded_room_adds_a_version_2_revision(client: TestClient) -> None:
    project_id, old = plant_version_1(client)
    current = client.get(f"/api/v1/projects/{project_id}").json()["scene"]

    response = client.put(
        f"/api/v1/projects/{project_id}/scene",
        json={"expected_revision": 1, "scene": current},
    )

    assert response.status_code == 200, response.text
    documents = stored_documents(client, project_id)
    assert documents[1] == old
    assert documents[2]["schema_version"] == 3


def test_clients_must_send_the_current_schema(client: TestClient) -> None:
    response = client.post("/api/v1/validate", json=version_1_document())
    assert response.status_code == 422


def test_doors_windows_obstacles_and_half_millimetres_round_trip(client: TestClient) -> None:
    body = scene(
        desk(
            width_mm=801,
            x_mm=400.5,
            access=[{"faces": ["left", "right"], "depth_mm": 600}],
            elevation_mm=20,
        )
    )
    door = {
        "kind": "door",
        "id": "d1",
        "name": "Door",
        "wall_index": 2,
        "offset_mm": 3000,
        "width_mm": 900,
        "height_mm": 2000,
        "door_type": "hinged",
        "hinge": "far",
        "swing": "inward",
        "open_angle_deg": 90,
        "track_depth_mm": 0,
    }
    window = {
        "kind": "window",
        "id": "w1",
        "name": "Window",
        "wall_index": 0,
        "offset_mm": 1500,
        "width_mm": 1200,
        "height_mm": 1200,
        "sill_height_mm": 900,
    }
    radiator = {
        "id": "o1",
        "name": "Radiator",
        "kind": "radiator",
        "width_mm": 1000,
        "depth_mm": 100,
        "height_mm": 600,
        "elevation_mm": 150,
        "x_mm": 2100,
        "y_mm": 50,
        "rotation_deg": 0,
    }
    body["room"]["openings"] = [door, window]
    body["room"]["features_confirmed"] = True
    body["obstacles"] = [radiator]
    sent = deepcopy(body)

    project = create(client, body=body)
    loaded = client.get(f"/api/v1/projects/{project['id']}").json()

    assert loaded["scene"] == sent
    assert loaded["report"]["checks_not_performed"] == []


def test_templates_carry_editable_access_suggestions(client: TestClient) -> None:
    templates = {t["id"]: t for t in client.get("/api/v1/furniture-templates").json()}
    assert templates["wardrobe"]["access"] == [{"faces": ["front"], "depth_mm": 600}]
    assert templates["rug"]["height_mm"] <= 50
