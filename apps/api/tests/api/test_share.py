"""Read-only share links: pinned, expiring, revocable, owner-only to manage."""

import hashlib
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from roomfit.db.models import ShareLink
from roomfit.db.share_links import MAX_ACTIVE_LINKS
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def links_url(project: str) -> str:
    return f"/api/v1/projects/{project}/share-links"


def share(client: TestClient, project: str, revision: int = 1, days: int = 7) -> dict:
    response = client.post(links_url(project), json={"revision": revision, "expires_in_days": days})
    assert response.status_code == 201, response.text
    return response.json()


def look(client: TestClient, token: str):  # type: ignore[no-untyped-def]
    return client.get(f"/api/v1/shared/{token}")


def rows(client: TestClient, project: str) -> list[ShareLink]:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        return list(db.scalars(select(ShareLink).where(ShareLink.project_id == uuid.UUID(project))))


def test_anyone_with_the_link_sees_that_version_and_nothing_about_the_owner(
    client: TestClient, make_client: MakeClient
) -> None:
    project = create(client, name="Ana's study", body=scene(desk()))["id"]
    link = share(client, project)
    stranger = make_client()  # not signed in

    response = look(stranger, link["token"])

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"name", "revision", "shared_at", "expires_at", "scene", "report"}
    assert body["name"] == "Ana's study"
    assert body["scene"] == scene(desk())
    assert body["report"]["status"]
    assert response.headers["x-robots-tag"] == "noindex, nofollow"
    assert response.headers["cache-control"] == "no-store"


def test_later_saves_do_not_change_what_a_link_shows(client: TestClient) -> None:
    project = create(client, body=scene(desk()))["id"]
    link = share(client, project)
    moved = scene(desk(x_mm=2000))
    saved = client.put(
        f"/api/v1/projects/{project}/scene", json={"expected_revision": 1, "scene": moved}
    )
    assert saved.status_code == 200

    assert look(client, link["token"]).json()["scene"] == scene(desk())
    newer = share(client, project, revision=2)
    assert look(client, newer["token"]).json()["scene"] == moved


def test_a_turned_off_link_stops_working_and_says_the_same_as_an_unknown_one(
    client: TestClient,
) -> None:
    project = create(client)["id"]
    link = share(client, project)

    assert client.delete(f"{links_url(project)}/{link['id']}").status_code == 204
    assert client.delete(f"{links_url(project)}/{link['id']}").status_code == 204

    gone = look(client, link["token"])
    unknown = look(client, "A" * 43)
    assert gone.status_code == unknown.status_code == 404
    assert gone.json() == unknown.json()
    assert gone.json()["error"]["code"] == "share_not_found"


def test_an_expired_link_stops_working(client: TestClient) -> None:
    project = create(client)["id"]
    link = share(client, project, days=1)
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(
            update(ShareLink)
            .where(ShareLink.project_id == uuid.UUID(project))
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        db.commit()

    assert look(client, link["token"]).status_code == 404
    assert client.get(links_url(project)).json() == []


def test_the_list_shows_working_links_without_tokens(client: TestClient) -> None:
    project = create(client)["id"]
    kept = share(client, project, days=30)
    dropped = share(client, project)
    client.delete(f"{links_url(project)}/{dropped['id']}")

    listed = client.get(links_url(project)).json()

    assert [link["id"] for link in listed] == [kept["id"]]
    assert "token" not in listed[0]
    expires = datetime.fromisoformat(listed[0]["expires_at"])
    created = datetime.fromisoformat(listed[0]["created_at"])
    assert timedelta(days=29, hours=23) < expires - created <= timedelta(days=30, seconds=5)


def test_only_a_hash_of_the_token_is_stored(client: TestClient) -> None:
    project = create(client)["id"]
    link = share(client, project)

    (row,) = rows(client, project)

    assert row.token_hash == hashlib.sha256(link["token"].encode()).hexdigest()
    assert link["token"] not in row.token_hash
    assert len(link["token"]) >= 40


def test_links_need_an_existing_version_and_an_offered_expiry(client: TestClient) -> None:
    project = create(client)["id"]

    missing = client.post(links_url(project), json={"revision": 9})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "revision_not_found"
    for body in ({"revision": 1, "expires_in_days": 3}, {"revision": "1"}, {"revision": 1, "x": 1}):
        assert client.post(links_url(project), json=body).status_code == 422
    assert rows(client, project) == []


def test_a_room_has_a_limited_number_of_working_links(client: TestClient) -> None:
    project = create(client)["id"]
    made = [share(client, project) for _ in range(MAX_ACTIVE_LINKS)]

    refused = client.post(links_url(project), json={"revision": 1})
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "too_many_share_links"

    client.delete(f"{links_url(project)}/{made[0]['id']}")
    share(client, project)


def test_another_user_cannot_make_see_or_turn_off_links(make_client: MakeClient) -> None:
    owner, other = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    project = create(owner)["id"]
    link = share(owner, project)
    own = create(other)["id"]

    assert other.post(links_url(project), json={"revision": 1}).status_code == 404
    assert other.get(links_url(project)).status_code == 404
    assert other.delete(f"{links_url(project)}/{link['id']}").status_code == 404
    # Nor through a room of their own.
    wrong = other.delete(f"{links_url(own)}/{link['id']}")
    assert wrong.status_code == 404
    assert wrong.json()["error"]["code"] == "share_link_not_found"
    assert look(other, link["token"]).status_code == 200


def test_deleting_the_room_removes_its_links(client: TestClient) -> None:
    project = create(client)["id"]
    link = share(client, project)

    assert client.delete(f"/api/v1/projects/{project}").status_code == 204

    assert look(client, link["token"]).status_code == 404
    assert rows(client, project) == []


@pytest.mark.parametrize("token", ["short", "has spaces in it, lots of them", "x" * 101])
def test_malformed_tokens_are_refused_before_any_lookup(client: TestClient, token: str) -> None:
    assert look(client, token).status_code in (404, 422)
