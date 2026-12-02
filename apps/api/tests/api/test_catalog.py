"""The catalog over HTTP, and favourites kept per user."""

import uuid
from collections.abc import Callable

from fastapi.testclient import TestClient

from roomfit.furniture import CATALOG
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]


def test_the_catalog_is_public(make_client: MakeClient) -> None:
    response = make_client().get("/api/v1/catalog")

    assert response.status_code == 200
    body = response.json()
    assert body["version"] == CATALOG.version
    assert len(body["families"]) == len(CATALOG.families)


def test_favourites_are_kept_in_order_and_per_user(make_client: MakeClient) -> None:
    ana, ben = make_client(uuid.uuid4()), make_client(uuid.uuid4())

    for family in ("rug", "armchair", "rug"):
        assert ana.put(f"/api/v1/catalog/favourites/{family}").status_code == 204

    assert ana.get("/api/v1/catalog/favourites").json() == {"family_ids": ["rug", "armchair"]}
    assert ben.get("/api/v1/catalog/favourites").json() == {"family_ids": []}

    assert ana.delete("/api/v1/catalog/favourites/rug").status_code == 204
    assert ana.delete("/api/v1/catalog/favourites/rug").status_code == 204
    assert ana.get("/api/v1/catalog/favourites").json() == {"family_ids": ["armchair"]}


def test_only_catalog_families_can_be_favourites(client: TestClient) -> None:
    missing = client.put("/api/v1/catalog/favourites/no-such-thing")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "family_not_found"

    malformed = client.put("/api/v1/catalog/favourites/Not_An_Id")
    assert malformed.status_code == 422
    assert client.get("/api/v1/catalog/favourites").json() == {"family_ids": []}


def test_an_item_keeps_its_appearance_through_save_and_reload(client: TestClient) -> None:
    look = {"family_id": "four-leg-desk", "finish_id": "walnut"}
    project = create(client, body=scene(desk(appearance=look)))

    item = client.get(f"/api/v1/projects/{project['id']}").json()["scene"]["items"][0]

    assert item["appearance"] == {**look, "color": None, "accent_color": None, "model": None}


def test_a_colour_from_a_photo_is_kept_and_must_be_a_plain_hex(client: TestClient) -> None:
    look = {
        "family_id": "four-leg-desk",
        "finish_id": "walnut",
        "color": "#7a5c3e",
        "accent_color": "#2b2b2b",
    }
    project = create(client, body=scene(desk(appearance=look)))
    item = client.get(f"/api/v1/projects/{project['id']}").json()["scene"]["items"][0]
    assert item["appearance"] == {**look, "model": None}

    for field in ("color", "accent_color"):
        for bad in ("red", "#7A5C3E", "#7a5c3", "url(x)"):
            body = scene(desk(appearance={**look, field: bad}))
            response = client.post("/api/v1/projects", json={"name": "x", "scene": body})
            assert response.status_code == 422, (field, bad)


def test_an_item_without_appearance_reads_back_as_none(client: TestClient) -> None:
    project = create(client, body=scene(desk()))

    item = client.get(f"/api/v1/projects/{project['id']}").json()["scene"]["items"][0]

    assert item["appearance"] is None


def test_appearance_ids_are_checked_for_shape_only(client: TestClient) -> None:
    # A family the catalog may drop later must not make a saved room unreadable.
    unknown = {"family_id": "retired-family", "finish_id": "retired-finish"}
    assert create(client, body=scene(desk(appearance=unknown)))["id"]

    bad = scene(desk(appearance={"family_id": "<script>", "finish_id": "oak"}))
    assert client.post("/api/v1/projects", json={"name": "x", "scene": bad}).status_code == 422
