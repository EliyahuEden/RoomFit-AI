"""Preferences and the account export: only your own data, all of it, and nothing secret."""

import uuid
from collections.abc import Callable

from fastapi.testclient import TestClient

from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def test_preferences_start_with_defaults_and_are_kept(client: TestClient) -> None:
    assert client.get("/api/v1/account/preferences").json() == {
        "default_unit": "cm",
        "reduce_motion": False,
    }

    saved = client.put(
        "/api/v1/account/preferences", json={"default_unit": "mm", "reduce_motion": True}
    )

    assert saved.status_code == 200
    assert client.get("/api/v1/account/preferences").json() == {
        "default_unit": "mm",
        "reduce_motion": True,
    }


def test_bad_preferences_are_refused(client: TestClient) -> None:
    for body in ({"default_unit": "inch"}, {"theme": "dark"}, {"reduce_motion": "yes please"}):
        assert client.put("/api/v1/account/preferences", json=body).status_code == 422


def test_the_export_holds_every_version_of_every_room_and_nothing_secret(
    client: TestClient, make_client: MakeClient
) -> None:
    room = create(client, name="Study", body=scene())
    client.put(
        f"/api/v1/projects/{room['id']}/scene",
        json={"expected_revision": 1, "scene": scene(desk())},
    )
    link = client.post(
        f"/api/v1/projects/{room['id']}/share-links", json={"revision": 2, "expires_in_days": 1}
    ).json()
    client.post(
        "/api/v1/library",
        json={
            "name": "Desk",
            "family_id": "four-leg-desk",
            "finish_id": "oak",
            "width_mm": 1200,
            "depth_mm": 600,
            "height_mm": 740,
            "dimension_source": "unconfirmed",
        },
    )
    other = make_client(uuid.uuid4())
    create(other, name="Someone else's room")

    response = client.get("/api/v1/account/export")

    assert response.status_code == 200
    assert response.headers["content-disposition"].startswith("attachment; filename=")
    data = response.json()
    [study] = data["rooms"]
    assert study["name"] == "Study"
    assert [v["version"] for v in study["versions"]] == [1, 2]
    assert study["versions"][1]["scene"]["items"][0]["name"] == "Desk"
    assert len(study["share_links"]) == 1
    assert [p["name"] for p in data["saved_furniture"]] == ["Desk"]
    text = response.text
    assert link["token"] not in text
    assert "Someone else's room" not in text
    assert "token_hash" not in text


def test_the_export_needs_sign_in(make_client: MakeClient) -> None:
    assert make_client().get("/api/v1/account/export").status_code == 401
