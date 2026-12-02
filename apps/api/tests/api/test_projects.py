import json
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from roomfit.db.models import SceneRevision
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def save(client: TestClient, project_id: str, expected: int, body: dict):
    return client.put(
        f"/api/v1/projects/{project_id}/scene",
        json={"expected_revision": expected, "scene": body},
    )


def revisions(client: TestClient, project_id: str) -> list[int]:
    with client.app.state.session_factory() as session:  # type: ignore[attr-defined]
        query = select(SceneRevision.revision).where(
            SceneRevision.project_id == uuid.UUID(project_id)
        )
        return sorted(session.scalars(query))


def test_health_checks_the_database(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok", "engine_version": "0.4.0"}


def test_templates_are_listed(client: TestClient) -> None:
    templates = client.get("/api/v1/furniture-templates").json()
    assert {"double-bed", "wardrobe", "desk"} <= {t["id"] for t in templates}


def test_scene_reloads_exactly(client: TestClient) -> None:
    body = scene(desk(rotation_deg=37, dimension_source="unconfirmed"), unit="m")
    project = create(client, body=body)

    loaded = client.get(f"/api/v1/projects/{project['id']}").json()

    assert loaded["scene"] == body
    assert loaded["revision"] == 1
    assert project["id"] in [p["id"] for p in client.get("/api/v1/projects").json()]


def test_save_appends_a_revision_and_keeps_history(client: TestClient) -> None:
    project = create(client)

    response = save(client, project["id"], 1, scene(desk()))

    assert response.status_code == 200
    assert response.json()["revision"] == 2
    assert client.get(f"/api/v1/projects/{project['id']}").json()["scene"] == scene(desk())
    assert revisions(client, project["id"]) == [1, 2]


def test_stale_save_is_rejected_and_overwrites_nothing(client: TestClient) -> None:
    project = create(client)
    assert save(client, project["id"], 1, scene(desk("first"))).status_code == 200

    response = save(client, project["id"], 1, scene(desk("second")))

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "stale_revision"
    assert response.json()["error"]["current_revision"] == 2
    loaded = client.get(f"/api/v1/projects/{project['id']}").json()
    assert [i["id"] for i in loaded["scene"]["items"]] == ["first"]


def test_retrying_a_save_that_already_succeeded_is_safe(client: TestClient) -> None:
    project = create(client)
    first = save(client, project["id"], 1, scene(desk()))
    retry = save(client, project["id"], 1, scene(desk()))

    assert first.status_code == retry.status_code == 200
    assert retry.json()["revision"] == 2
    assert revisions(client, project["id"]) == [1, 2]


def test_concurrent_writers_get_exactly_one_success(client: TestClient) -> None:
    project = create(client)
    bodies = [scene(desk(f"writer{n}")) for n in range(8)]

    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda b: save(client, project["id"], 1, b).status_code, bodies))

    assert sorted(statuses) == [200] + [409] * 7
    assert revisions(client, project["id"]) == [1, 2]


def test_another_user_cannot_see_or_change_a_project(make_client: MakeClient) -> None:
    owner, intruder = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    project = create(owner, body=scene(desk()))

    assert intruder.get(f"/api/v1/projects/{project['id']}").status_code == 404
    assert save(intruder, project["id"], 1, scene()).status_code == 404
    # A wrong revision must not reveal that the project exists.
    assert save(intruder, project["id"], 99, scene()).status_code == 404
    assert intruder.get("/api/v1/projects").json() == []
    assert owner.get(f"/api/v1/projects/{project['id']}").json()["scene"] == scene(desk())


def test_colliding_scene_saves_but_is_reported_invalid(client: TestClient) -> None:
    project = create(client, body=scene(desk("a"), desk("b")))

    assert project["report"]["status"] == "invalid"
    assert [i["code"] for i in project["report"]["issues"]] == ["item_overlap"]


def test_validate_does_not_persist(client: TestClient) -> None:
    response = client.post("/api/v1/validate", json=scene(desk()))

    assert response.json()["status"] == "partially_verified"
    assert "door_swing" in [s["check"] for s in response.json()["checks_not_performed"]]
    assert client.get("/api/v1/projects").json() == []


def test_invalid_room_is_rejected_with_a_readable_reason(client: TestClient) -> None:
    body = scene()
    # Walls that cross each other (a bow tie), which no real room has.
    vertices = body["room"]["vertices"]
    vertices[1], vertices[2] = vertices[2], vertices[1]

    response = client.post("/api/v1/projects", json={"name": "Bad", "scene": body})

    assert response.status_code == 422
    assert "cross or touch" in response.json()["error"]["message"]
    assert client.get("/api/v1/projects").json() == []


def test_invalid_save_leaves_the_stored_scene_alone(client: TestClient) -> None:
    project = create(client, body=scene(desk()))

    response = save(client, project["id"], 1, scene(desk(width_mm=-1)))

    assert response.status_code == 422
    assert client.get(f"/api/v1/projects/{project['id']}").json()["revision"] == 1


def test_unknown_project_is_404(client: TestClient) -> None:
    assert client.get(f"/api/v1/projects/{uuid.uuid4()}").status_code == 404


def test_project_limit(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_projects_per_user=2)
    create(client)
    create(client)

    response = client.post("/api/v1/projects", json={"name": "Third", "scene": scene()})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "project_limit"


def test_oversized_body_is_rejected(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_request_bytes=1000)
    body = json.dumps(scene(*[desk(f"d{n}") for n in range(20)])).encode()
    headers = {"content-type": "application/json"}

    assert client.post("/api/v1/validate", content=body, headers=headers).status_code == 413
    # Chunked upload: no Content-Length to trust.
    chunks = (body[i : i + 100] for i in range(0, len(body), 100))
    assert client.post("/api/v1/validate", content=chunks, headers=headers).status_code == 413


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", "/api/v1/projects"), ("GET", "/api/auth/me"), ("POST", "/api/v1/validate")],
)
def test_foreign_host_header_is_rejected(client: TestClient, method: str, path: str) -> None:
    assert client.request(method, path, headers={"host": "evil.example"}).status_code == 400


def test_only_the_health_check_answers_any_host(client: TestClient) -> None:
    # Hosting platforms probe it from inside their network with their own Host.
    # It returns a status and the engine version, nothing about any user.
    response = client.get("/api/health", headers={"host": "10.0.0.7:10000"})
    assert response.json() == {"status": "ok", "engine_version": "0.4.0"}
