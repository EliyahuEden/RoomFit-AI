"""Version history, restore, and managing rooms from the dashboard."""

import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import httpx2
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from roomfit.db.models import Project, SceneRevision
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def save(client: TestClient, project: str, expected: int, body: dict) -> httpx2.Response:
    return client.put(
        f"/api/v1/projects/{project}/scene", json={"expected_revision": expected, "scene": body}
    )


def history(client: TestClient, project: str) -> list[dict]:
    return client.get(f"/api/v1/projects/{project}/revisions").json()


def restore(client: TestClient, project: str, revision: int, expected: int) -> httpx2.Response:
    return client.post(
        f"/api/v1/projects/{project}/revisions/{revision}/restore",
        json={"expected_revision": expected},
    )


def stored(client: TestClient, project: str) -> list[int]:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        query = select(SceneRevision.revision).where(SceneRevision.project_id == uuid.UUID(project))
        return sorted(db.scalars(query))


def three_versions(client: TestClient) -> str:
    project = create(client)["id"]
    save(client, project, 1, scene(desk("a")))
    save(client, project, 2, scene(desk("a"), desk("b", x_mm=2500)))
    return project


# ---------------------------------------------------------------- history


def test_history_lists_versions_newest_first_with_their_origin(client: TestClient) -> None:
    project = three_versions(client)

    listed = history(client, project)

    assert [(r["revision"], r["origin"], r["item_count"]) for r in listed] == [
        (3, "edit", 2),
        (2, "edit", 1),
        (1, "created", 0),
    ]


def test_a_version_can_be_viewed_with_its_own_fit_report(client: TestClient) -> None:
    project = three_versions(client)

    old = client.get(f"/api/v1/projects/{project}/revisions/2").json()

    assert old["scene"] == scene(desk("a"))
    assert old["report"]["status"] == "partially_verified"
    assert client.get(f"/api/v1/projects/{project}/revisions/9").status_code == 404


def test_restore_copies_an_old_version_forward_and_keeps_everything(client: TestClient) -> None:
    project = three_versions(client)

    response = restore(client, project, 2, expected=3)

    assert response.status_code == 200, response.text
    assert response.json()["revision"] == 4
    assert response.json()["scene"] == scene(desk("a"))
    assert stored(client, project) == [1, 2, 3, 4]
    assert history(client, project)[0]["origin"] == "restore"
    # The version that was replaced can itself be restored.
    assert restore(client, project, 3, expected=4).json()["scene"]["items"][1]["id"] == "b"


def test_a_stale_restore_overwrites_nothing(client: TestClient) -> None:
    project = three_versions(client)

    response = restore(client, project, 1, expected=2)

    assert response.status_code == 409
    assert response.json()["error"]["current_revision"] == 3
    assert stored(client, project) == [1, 2, 3]


def test_retrying_a_restore_is_safe(client: TestClient) -> None:
    project = three_versions(client)

    first, retry = restore(client, project, 1, expected=3), restore(client, project, 1, expected=3)

    assert first.status_code == retry.status_code == 200
    assert retry.json()["revision"] == 4
    assert stored(client, project) == [1, 2, 3, 4]


def test_restore_and_save_racing_lose_no_work(client: TestClient) -> None:
    for _ in range(6):
        project = three_versions(client)
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [
                pool.submit(restore, client, project, 1, 3),
                pool.submit(save, client, project, 3, scene(desk("manual"))),
            ]
            outcomes = sorted(job.result().status_code for job in jobs)

        assert outcomes == [200, 409]
        assert stored(client, project) == [1, 2, 3, 4]


def test_suggestions_and_their_undo_are_labelled(client: TestClient) -> None:
    project = create(client, body=scene(desk("a")))["id"]
    url = f"/api/v1/projects/{project}/proposals"
    move = {"op": "move_item", "item_id": "a", "x_mm": 2000, "y_mm": 2000, "rotation_deg": 0}
    proposal = client.post(
        url, json={"base_revision": 1, "title": "t", "operations": [move]}
    ).json()
    client.post(f"{url}/{proposal['id']}/apply", json={"expected_revision": 1})
    client.post(f"{url}/{proposal['id']}/undo", json={"expected_revision": 2})

    assert [r["origin"] for r in history(client, project)] == ["undo", "suggestion", "created"]


def test_revisions_from_before_origins_were_recorded(client: TestClient) -> None:
    project = three_versions(client)
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(update(SceneRevision).values(origin=None))
        db.commit()

    assert [r["origin"] for r in history(client, project)] == ["unknown", "unknown", "created"]


def test_an_old_schema_version_restores_as_the_current_schema(client: TestClient) -> None:
    project = three_versions(client)
    old = scene(desk("a"))
    old["schema_version"] = 2
    del old["items"][0]["locked"]
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(
            update(SceneRevision)
            .where(SceneRevision.project_id == uuid.UUID(project), SceneRevision.revision == 2)
            .values(document=old, schema_version=2)
        )
        db.commit()

    restored = restore(client, project, 2, expected=3).json()["scene"]

    assert restored["schema_version"] == 3 and restored["items"][0]["locked"] is False


# ---------------------------------------------------------------- dashboard cards


def test_the_room_list_carries_a_plan_preview_and_status(client: TestClient) -> None:
    project = create(client, body=scene(desk("a", dimension_source="unconfirmed")))["id"]

    [card] = [p for p in client.get("/api/v1/projects").json() if p["id"] == project]

    assert card["preview"]["outline"] == [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]
    assert card["preview"]["items"] == [
        {"kind": "desk", "corners": [[1.0, 1.0], [1401.0, 1.0], [1401.0, 701.0], [1.0, 701.0]]}
    ]
    assert (card["status"], card["item_count"], card["unconfirmed_count"]) == (
        "partially_verified",
        1,
        1,
    )
    # An older room without a status counts from its estimate flag.
    assert card["geometry_status"] == "measured"


def test_the_room_list_says_how_the_room_was_measured(client: TestClient) -> None:
    document = scene()
    document["room"].update(size_estimated=True, geometry_status="calibrated")
    project = create(client, body=document)["id"]
    [card] = [p for p in client.get("/api/v1/projects").json() if p["id"] == project]
    assert card["geometry_status"] == "calibrated"


def test_rename(client: TestClient) -> None:
    project = create(client)["id"]

    renamed = client.patch(f"/api/v1/projects/{project}", json={"name": "  Studio flat  "})

    assert renamed.json()["name"] == "Studio flat"
    assert client.patch(f"/api/v1/projects/{project}", json={"name": " "}).status_code == 422
    assert client.get(f"/api/v1/projects/{project}").json()["name"] == "Studio flat"


def test_duplicate_copies_the_current_scene_into_a_new_room(client: TestClient) -> None:
    project = three_versions(client)

    copy = client.post(f"/api/v1/projects/{project}/duplicate", json={"name": "Copy"})

    assert copy.status_code == 201
    body = copy.json()
    assert (body["name"], body["revision"]) == ("Copy", 1)
    assert body["scene"] == client.get(f"/api/v1/projects/{project}").json()["scene"]
    assert stored(client, body["id"]) == [1]


def test_duplicate_respects_the_room_limit(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_projects_per_user=1)
    project = create(client)["id"]

    response = client.post(f"/api/v1/projects/{project}/duplicate", json={"name": "x"})

    assert response.status_code == 409


def test_delete_removes_the_room_and_all_its_versions(client: TestClient) -> None:
    project = three_versions(client)

    assert client.delete(f"/api/v1/projects/{project}").status_code == 204

    assert client.get(f"/api/v1/projects/{project}").status_code == 404
    assert stored(client, project) == []
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        assert db.get(Project, uuid.UUID(project)) is None


# ---------------------------------------------------------------- isolation


def test_another_user_cannot_see_restore_rename_copy_or_delete(make_client: MakeClient) -> None:
    owner, other = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    project = three_versions(owner)
    base = f"/api/v1/projects/{project}"

    responses = [
        other.get(f"{base}/revisions"),
        other.get(f"{base}/revisions/1"),
        restore(other, project, 1, expected=3),
        other.patch(base, json={"name": "mine"}),
        other.post(f"{base}/duplicate", json={"name": "mine"}),
        other.delete(base),
    ]

    assert [r.status_code for r in responses] == [404] * 6
    assert stored(owner, project) == [1, 2, 3]
    assert owner.get(base).json()["name"] == "Bedroom"
    assert other.get("/api/v1/projects").json() == []


def test_archived_rooms_leave_the_main_list_but_keep_everything(client: TestClient) -> None:
    kept = create(client, name="Kept")["id"]
    old = create(client, name="Old flat", body=scene(desk()))["id"]

    archived = client.post(f"/api/v1/projects/{old}/archive")
    assert archived.status_code == 200 and archived.json()["archived"] is True

    assert [p["id"] for p in client.get("/api/v1/projects").json()] == [kept]
    [listed] = client.get("/api/v1/projects", params={"archived": True}).json()
    assert listed["id"] == old and listed["archived"] is True
    # Still opens, with its furniture.
    assert client.get(f"/api/v1/projects/{old}").json()["scene"] == scene(desk())

    restored = client.post(f"/api/v1/projects/{old}/unarchive")
    assert restored.json()["archived"] is False
    assert {p["id"] for p in client.get("/api/v1/projects").json()} == {kept, old}


def test_nobody_else_can_archive_a_room(client: TestClient, make_client: MakeClient) -> None:
    room = create(client)["id"]
    other = make_client(uuid.uuid4())

    assert other.post(f"/api/v1/projects/{room}/archive").status_code == 404
    assert other.post(f"/api/v1/projects/{room}/unarchive").status_code == 404
    assert client.get(f"/api/v1/projects/{room}").json()["archived"] is False


def test_rooms_can_be_grouped_into_a_home_by_their_owner(
    client: TestClient, make_client: MakeClient
) -> None:
    room = create(client)["id"]

    grouped = client.put(f"/api/v1/projects/{room}/home", json={"home": "  New flat  "})

    assert grouped.status_code == 200 and grouped.json()["home"] == "New flat"
    assert client.get("/api/v1/projects").json()[0]["home"] == "New flat"
    assert client.put(f"/api/v1/projects/{room}/home", json={"home": ""}).json()["home"] is None
    other = make_client(uuid.uuid4())
    assert other.put(f"/api/v1/projects/{room}/home", json={"home": "Mine"}).status_code == 404
    long = client.put(f"/api/v1/projects/{room}/home", json={"home": "x" * 81})
    assert long.status_code == 422
