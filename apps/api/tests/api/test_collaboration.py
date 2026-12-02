"""Sharing a room with people: who can do what, and nothing more.

Owner: everything. Editor: open, change, save, restore, apply suggestions, add
photos, comment. Viewer: open, read history, suggestions and photos, comment,
copy. Anyone else: nothing, and the same 404 as a room that doesn't exist.
"""

import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from roomfit.db.models import ProjectInvite, SceneRevision
from tests.api.conftest import create, desk, scene
from tests.api.test_photos import jpeg

MakeClient = Callable[..., TestClient]


def url(project: str, rest: str = "") -> str:
    return f"/api/v1/projects/{project}{rest}"


def invite(owner: TestClient, project: str, role: str) -> str:
    response = owner.post(url(project, "/invites"), json={"role": role})
    assert response.status_code == 201, response.text
    return str(response.json()["token"])


def join(person: TestClient, token: str) -> None:
    response = person.post(f"/api/v1/invites/{token}/accept")
    assert response.status_code == 200, response.text


@pytest.fixture
def people(make_client: MakeClient) -> dict[str, TestClient]:
    return {name: make_client(uuid.uuid4()) for name in ("owner", "editor", "viewer", "stranger")}


@pytest.fixture
def room(people: dict[str, TestClient]) -> str:
    project = create(people["owner"], name="Shared bedroom", body=scene(desk()))["id"]
    join(people["editor"], invite(people["owner"], project, "editor"))
    join(people["viewer"], invite(people["owner"], project, "viewer"))
    return str(project)


def save(client: TestClient, project: str, expected: int, body: dict):  # type: ignore[no-untyped-def]
    return client.put(url(project, "/scene"), json={"expected_revision": expected, "scene": body})


def test_invited_people_see_the_room_in_their_list_with_their_role(
    people: dict[str, TestClient], room: str
) -> None:
    for name, role in (("editor", "editor"), ("viewer", "viewer")):
        [card] = [c for c in people[name].get("/api/v1/projects").json() if c["id"] == room]
        assert card["role"] == role
        assert people[name].get(url(room)).json()["role"] == role
    assert people["owner"].get(url(room)).json()["role"] == "owner"
    assert all(c["id"] != room for c in people["stranger"].get("/api/v1/projects").json())


def test_an_editor_can_change_the_room_and_the_history_says_so(
    people: dict[str, TestClient], room: str
) -> None:
    moved = scene(desk(x_mm=2000))
    assert save(people["editor"], room, 1, moved).status_code == 200
    assert people["owner"].get(url(room)).json()["scene"] == moved
    restored = people["editor"].post(
        url(room, "/revisions/1/restore"), json={"expected_revision": 2}
    )
    assert restored.status_code == 200
    photo = people["editor"].post(
        url(room, "/photos"), content=jpeg(), headers={"content-type": "image/jpeg"}
    )
    assert photo.status_code == 201


def test_a_viewer_can_look_but_not_change(people: dict[str, TestClient], room: str) -> None:
    viewer = people["viewer"]
    assert viewer.get(url(room)).status_code == 200
    assert viewer.get(url(room, "/revisions")).status_code == 200
    assert viewer.get(url(room, "/proposals")).status_code == 200
    assert viewer.get(url(room, "/photos")).status_code == 200

    assert save(viewer, room, 1, scene()).status_code == 404
    assert (
        viewer.post(url(room, "/revisions/1/restore"), json={"expected_revision": 1}).status_code
        == 404
    )
    assert (
        viewer.post(url(room, "/layouts"), json={"base_revision": 1, "seed": 0}).status_code == 404
    )
    move = {"op": "move_item", "item_id": "desk", "x_mm": 2000, "y_mm": 1000, "rotation_deg": 0}
    proposal = viewer.post(
        url(room, "/proposals"), json={"base_revision": 1, "title": "x", "operations": [move]}
    )
    assert proposal.status_code == 404
    upload = viewer.post(
        url(room, "/photos"), content=jpeg(), headers={"content-type": "image/jpeg"}
    )
    assert upload.status_code == 404
    assert people["owner"].get(url(room)).json()["revision"] == 1


@pytest.mark.parametrize("who", ["editor", "viewer"])
def test_only_the_owner_manages_the_room_its_links_and_its_people(
    people: dict[str, TestClient], room: str, who: str
) -> None:
    person = people[who]
    assert person.patch(url(room), json={"name": "Mine now"}).status_code == 404
    assert person.post(url(room, "/archive")).status_code == 404
    assert person.delete(url(room)).status_code == 404
    link = person.post(url(room, "/share-links"), json={"revision": 1, "expires_in_days": 1})
    assert link.status_code == 404
    assert person.get(url(room, "/share-links")).status_code == 404
    assert person.post(url(room, "/invites"), json={"role": "editor"}).status_code == 404
    assert person.get(url(room, "/members")).status_code == 404
    assert people["owner"].get(url(room)).json()["name"] == "Shared bedroom"


def test_anyone_who_can_open_a_room_can_make_their_own_copy(
    people: dict[str, TestClient], room: str
) -> None:
    copy = people["viewer"].post(url(room, "/duplicate"), json={"name": "My copy"})
    assert copy.status_code == 201 and copy.json()["role"] == "owner"
    assert people["owner"].get(url(copy.json()["id"])).status_code == 404


def test_strangers_get_the_same_not_found_for_everything(
    people: dict[str, TestClient], room: str
) -> None:
    stranger = people["stranger"]
    for path in ("", "/revisions", "/proposals", "/photos", "/comments", "/members", "/invites"):
        assert stranger.get(url(room, path)).status_code == 404, path
    assert stranger.post(url(room, "/comments"), json={"body": "hi"}).status_code == 404
    assert stranger.delete(url(room, "/membership")).status_code == 404


def test_an_invitation_works_once_and_never_after_it_expires_or_is_withdrawn(
    people: dict[str, TestClient], make_client: MakeClient
) -> None:
    owner = people["owner"]
    project = create(owner)["id"]
    token = invite(owner, project, "viewer")
    info = people["stranger"].get(f"/api/v1/invites/{token}").json()
    assert (info["role"], info["room_name"]) == ("viewer", "Bedroom")
    join(people["stranger"], token)
    late = make_client(uuid.uuid4())
    assert late.post(f"/api/v1/invites/{token}/accept").status_code == 404

    expired = invite(owner, project, "editor")
    with owner.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(
            update(ProjectInvite)
            .where(ProjectInvite.role == "editor", ProjectInvite.project_id == uuid.UUID(project))
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        db.commit()
    assert late.post(f"/api/v1/invites/{expired}/accept").status_code == 404

    withdrawn = invite(owner, project, "editor")
    [open_invite] = owner.get(url(project, "/invites")).json()
    assert "token" not in open_invite
    owner.delete(url(project, f"/invites/{open_invite['id']}"))
    assert late.get(f"/api/v1/invites/{withdrawn}").status_code == 404
    assert (
        owner.post(f"/api/v1/invites/{invite(owner, project, 'viewer')}/accept").status_code == 409
    )


def test_an_invitation_never_lowers_a_role(people: dict[str, TestClient], room: str) -> None:
    join(people["editor"], invite(people["owner"], room, "viewer"))
    assert people["editor"].get(url(room)).json()["role"] == "editor"


def test_removing_or_leaving_ends_access(people: dict[str, TestClient], room: str) -> None:
    owner = people["owner"]
    members = {m["role"]: m["user_id"] for m in owner.get(url(room, "/members")).json()}
    owner.put(url(room, f"/members/{members['viewer']}"), json={"role": "editor"})
    assert save(people["viewer"], room, 1, scene()).status_code == 200

    owner.delete(url(room, f"/members/{members['viewer']}"))
    assert people["viewer"].get(url(room)).status_code == 404
    assert people["editor"].delete(url(room, "/membership")).status_code == 204
    assert people["editor"].get(url(room)).status_code == 404
    assert owner.delete(url(room, "/membership")).status_code == 404  # owners don't leave


def test_an_editors_saved_work_stays_when_they_delete_their_account(
    people: dict[str, TestClient], room: str
) -> None:
    save(people["editor"], room, 1, scene(desk(x_mm=2000)))
    confirm = {"confirm": "delete my account"}
    assert people["editor"].request("DELETE", "/api/v1/account", json=confirm).status_code == 204

    detail = people["owner"].get(url(room)).json()
    assert detail["revision"] == 2 and detail["scene"]["items"][0]["x_mm"] == 2000
    with people["owner"].app.state.session_factory() as db:  # type: ignore[attr-defined]
        author = db.scalar(
            select(SceneRevision.created_by).where(
                SceneRevision.project_id == uuid.UUID(room), SceneRevision.revision == 2
            )
        )
    assert author is None


def test_comments_are_shared_and_only_their_author_or_the_owner_change_them(
    people: dict[str, TestClient], room: str
) -> None:
    viewer, editor, owner = people["viewer"], people["editor"], people["owner"]
    posted = viewer.post(url(room, "/comments"), json={"body": "  Is the desk too close?  "})
    assert posted.status_code == 201 and posted.json()["body"] == "Is the desk too close?"
    comment = posted.json()["id"]

    [seen] = editor.get(url(room, "/comments")).json()
    assert (seen["body"], seen["mine"]) == ("Is the desk too close?", False)
    assert editor.delete(url(room, f"/comments/{comment}")).status_code == 404
    assert editor.put(url(room, f"/comments/{comment}"), json={"resolved": True}).status_code == 404
    assert viewer.put(url(room, f"/comments/{comment}"), json={"resolved": True}).status_code == 204
    assert owner.get(url(room, "/comments")).json()[0]["resolved"] is True
    assert owner.delete(url(room, f"/comments/{comment}")).status_code == 204
    assert viewer.get(url(room, "/comments")).json() == []
    assert viewer.post(url(room, "/comments"), json={"body": "   "}).status_code == 422
