"""The furniture library: owner-only pieces, checked looks, one photo each, cleaned up."""

import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from roomfit.db.models import Job
from roomfit.photos import keys
from tests.api.conftest import create
from tests.api.test_photos import exists, jpeg, run_jobs

MakeClient = Callable[..., TestClient]
URL = "/api/v1/library"
DESK = {
    "name": "My oak desk",
    "family_id": "four-leg-desk",
    "finish_id": "walnut",
    "width_mm": 1200,
    "depth_mm": 600,
    "height_mm": 740,
    "dimension_source": "user_confirmed",
}


@pytest.fixture(autouse=True)
def no_leftover_jobs(client: TestClient) -> None:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(Job))
        db.commit()


def add(client: TestClient, **changes: object) -> dict:
    response = client.post(URL, json={**DESK, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def add_photo(client: TestClient, item: str) -> str:
    response = client.post(
        f"{URL}/{item}/photo",
        content=jpeg(with_location=True),
        headers={"content-type": "image/jpeg"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_a_saved_piece_takes_its_kind_from_the_model_and_lists_newest_first(
    client: TestClient,
) -> None:
    first = add(client)
    second = add(
        client,
        name="Bookcase",
        family_id="open-bookcase",
        finish_id="white",
        width_mm=800,
        depth_mm=300,
        height_mm=1800,
    )

    listed = client.get(URL).json()

    assert [i["id"] for i in listed] == [second["id"], first["id"]]
    assert first["kind"] == "desk" and second["kind"] == "storage"
    assert first["color"] is None and first["photo"] is None


@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"family_id": "no-such-model"}, "no such furniture model"),
        ({"finish_id": "olive"}, "does not come in that finish"),
        ({"color": "Red"}, "color"),
        ({"accent_color": "#12345"}, "accent_color"),
        ({"width_mm": 5}, "width_mm"),
        ({"height_mm": 200, "family_id": "rug", "finish_id": "sand"}, "rug"),
        ({"name": ""}, "name"),
        ({"locked": True}, "locked"),
    ],
    ids=["family", "finish", "colour", "accent", "tiny", "thick-rug", "no-name", "extra-field"],
)
def test_pieces_are_checked_against_the_catalog_and_the_room_limits(
    client: TestClient, changes: dict, reason: str
) -> None:
    response = client.post(URL, json={**DESK, **changes})

    assert response.status_code == 422
    assert reason in response.json()["error"]["message"]
    assert client.get(URL).json() == []


def test_a_piece_can_be_changed_and_deleted(client: TestClient) -> None:
    item = add(client)

    changed = client.put(
        f"{URL}/{item['id']}",
        json={**DESK, "color": "#6b4f3a", "accent_color": "#1f1f1f", "width_mm": 1300},
    )
    assert changed.status_code == 200
    body = changed.json()
    assert (body["color"], body["accent_color"], body["width_mm"]) == ("#6b4f3a", "#1f1f1f", 1300)

    assert client.delete(f"{URL}/{item['id']}").status_code == 204
    assert client.get(URL).json() == []


def test_nobody_else_can_see_change_photograph_or_delete_a_piece(
    client: TestClient, make_client: MakeClient
) -> None:
    item = add(client)["id"]
    add_photo(client, item)
    run_jobs(client)
    other = make_client(uuid.uuid4())

    assert other.get(URL).json() == []
    assert other.put(f"{URL}/{item}", json=DESK).status_code == 404
    assert other.delete(f"{URL}/{item}").status_code == 404
    assert other.get(f"{URL}/{item}/photo/image").status_code == 404
    photo = other.post(
        f"{URL}/{item}/photo", content=jpeg(), headers={"content-type": "image/jpeg"}
    )
    assert photo.status_code == 404
    assert client.get(f"{URL}/{item}/photo/image").status_code == 200


def test_the_photo_is_cleaned_offers_colours_and_replacing_it_deletes_the_old_files(
    client: TestClient,
) -> None:
    item = add(client)["id"]
    first = uuid.UUID(add_photo(client, item))
    run_jobs(client)
    [listed] = client.get(URL).json()
    assert listed["photo"]["status"] == "ready" and listed["photo"]["colours"]
    image = client.get(f"{URL}/{item}/photo/image", params={"size": "thumbnail"})
    assert image.status_code == 200 and b"PhoneMaker" not in image.content

    second = uuid.UUID(add_photo(client, item))
    run_jobs(client)

    assert client.get(URL).json()[0]["photo"]["id"] == str(second)
    assert not any(exists(client, key) for key in keys.all_keys(first))
    assert exists(client, keys.image_key(second))
    # Library photos are not room photos.
    room = create(client)["id"]
    assert client.get(f"/api/v1/projects/{room}/photos").json() == []


def test_deleting_a_piece_or_the_account_deletes_photo_files(client: TestClient) -> None:
    kept, dropped = add(client)["id"], add(client, name="Old desk")["id"]
    photos = {item: uuid.UUID(add_photo(client, item)) for item in (kept, dropped)}
    run_jobs(client)

    client.delete(f"{URL}/{dropped}")
    run_jobs(client)
    assert not exists(client, keys.image_key(photos[dropped]))
    assert exists(client, keys.image_key(photos[kept]))

    client.request("DELETE", "/api/v1/account", json={"confirm": "delete my account"})
    run_jobs(client)
    assert not exists(client, keys.image_key(photos[kept]))


def test_the_library_holds_a_limited_number_of_pieces(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_library_items=2)
    add(client)
    add(client)

    response = client.post(URL, json=DESK)

    assert response.status_code == 409 and response.json()["error"]["code"] == "library_limit"


def test_a_piece_without_a_photo_has_no_image(client: TestClient) -> None:
    item = add(client)["id"]
    assert client.get(f"{URL}/{item}/photo/image").status_code == 404
