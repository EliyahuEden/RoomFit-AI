"""Layout options over HTTP. Asking never changes a room; choosing goes through proposals."""

import uuid
from collections.abc import Callable

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from roomfit.api import layout_routes
from roomfit.db.models import Proposal, SceneRevision
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def furnished(client: TestClient) -> str:
    wardrobe = desk(
        "wardrobe",
        name="Wardrobe",
        kind="wardrobe",
        width_mm=1200,
        depth_mm=600,
        height_mm=2100,
        x_mm=2000,
        y_mm=1500,
        access=[{"faces": ["front"], "depth_mm": 600}],
    )
    return create(client, body=scene(desk(x_mm=2000, y_mm=1500), wardrobe))["id"]


def ask(client: TestClient, project: str, **body: object) -> dict:
    response = client.post(f"/api/v1/projects/{project}/layouts", json={"base_revision": 1, **body})
    assert response.status_code == 200, response.text
    return response.json()


def counts(client: TestClient, project: str) -> tuple[int, int]:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        pid = uuid.UUID(project)
        revisions = db.scalar(
            select(func.count()).select_from(SceneRevision).where(SceneRevision.project_id == pid)
        )
        proposals = db.scalar(
            select(func.count()).select_from(Proposal).where(Proposal.project_id == pid)
        )
        return revisions or 0, proposals or 0


def test_options_are_checked_and_change_nothing(client: TestClient) -> None:
    project = furnished(client)
    before = client.get(f"/api/v1/projects/{project}").json()

    result = ask(client, project)

    assert result["outcome"] == "found"
    assert result["base_revision"] == 1
    assert [o["label"] for o in result["options"]] == ["A", "B", "C"][: len(result["options"])]
    for option in result["options"]:
        assert all(i["severity"] != "error" for i in option["report"]["issues"])
        assert {op["op"] for op in option["operations"]} == {"move_item"}
    assert client.get(f"/api/v1/projects/{project}").json() == before
    assert counts(client, project) == (1, 0)


def test_the_same_seed_returns_the_same_options(client: TestClient) -> None:
    project = furnished(client)
    first = ask(client, project, seed=3)
    again = ask(client, project, seed=3)
    assert [o["operations"] for o in first["options"]] == [
        o["operations"] for o in again["options"]
    ]


def test_a_chosen_option_becomes_an_ordinary_proposal(client: TestClient) -> None:
    project = furnished(client)
    option = ask(client, project)["options"][0]

    created = client.post(
        f"/api/v1/projects/{project}/proposals",
        json={"base_revision": 1, "title": "Layout option A", "operations": option["operations"]},
    )
    assert created.status_code == 201, created.text
    proposal = created.json()
    # The server recomputes the result itself; it matches what the option showed.
    assert proposal["candidate_report"]["status"] == option["report"]["status"]
    assert counts(client, project) == (1, 1)

    applied = client.post(
        f"/api/v1/projects/{project}/proposals/{proposal['id']}/apply",
        json={"expected_revision": 1},
    )
    assert applied.status_code == 200, applied.text
    assert applied.json()["project"]["revision"] == 2


def test_options_for_an_old_revision_are_refused(client: TestClient) -> None:
    project = furnished(client)
    response = client.post(f"/api/v1/projects/{project}/layouts", json={"base_revision": 2})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "stale_revision"


def test_bad_requests_are_refused(client: TestClient) -> None:
    project = furnished(client)
    url = f"/api/v1/projects/{project}/layouts"
    for body in (
        {"base_revision": 1, "count": 4},
        {"base_revision": 1, "seed": -1},
        {"base_revision": 1, "seed": "1"},
        {"base_revision": 1, "locked": ["desk"]},
    ):
        assert client.post(url, json=body).status_code == 422, body


def test_another_user_cannot_ask_about_a_room(make_client: MakeClient) -> None:
    owner, other = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    project = furnished(owner)
    response = other.post(f"/api/v1/projects/{project}/layouts", json={"base_revision": 1})
    assert response.status_code == 404


def test_one_search_at_a_time_per_user(client: TestClient, monkeypatch: object) -> None:
    project = furnished(client)

    class AlwaysBusy(set[uuid.UUID]):
        def __contains__(self, _: object) -> bool:
            return True

    monkeypatch.setattr(layout_routes, "_running", AlwaysBusy())  # type: ignore[attr-defined]
    response = client.post(f"/api/v1/projects/{project}/layouts", json={"base_revision": 1})
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "layout_busy"


def test_an_impossible_room_says_why(client: TestClient) -> None:
    tall = desk(height_mm=2700)
    project = create(client, body=scene(tall))["id"]
    result = ask(client, project)
    assert result["outcome"] == "proven_infeasible"
    assert result["options"] == []
    assert "ceiling" in result["reasons"][0]
