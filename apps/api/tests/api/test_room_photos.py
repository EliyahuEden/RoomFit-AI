"""Photos to room: wall tags, surfaces from photos, and the switched-off suggestion service."""

import io
import uuid
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from sqlalchemy import delete, func, select

from roomfit.db.models import AssetSpend, Job
from roomfit.photos import keys
from roomfit.roomscan import service
from roomfit.roomscan.providers import FixtureProvider, Suggestion, SuggestionFailed
from tests.api.conftest import create, scene
from tests.api.test_photos import exists, photos_url, run_jobs, store_of, upload

MakeClient = Callable[..., TestClient]
PATCH = [[0.3, 0.4], [0.7, 0.4], [0.9, 0.9], [0.1, 0.9]]


def floor_photo() -> bytes:
    image = Image.new("RGB", (1600, 1200), (235, 230, 220))
    draw = ImageDraw.Draw(image)
    draw.polygon([(480, 480), (1120, 480), (1440, 1080), (160, 1080)], fill=(160, 110, 70))
    out = io.BytesIO()
    image.save(out, "JPEG")
    return out.getvalue()


@pytest.fixture(autouse=True)
def no_leftover_jobs(client: TestClient) -> None:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(Job))
        db.commit()


def ready_photo(client: TestClient, project: str, data: bytes | None = None) -> str:
    pid = upload(client, project, data or floor_photo()).json()["id"]
    run_jobs(client)
    return str(pid)


def surfaces_url(project: str) -> str:
    return f"/api/v1/projects/{project}/surfaces"


def new_surface(client: TestClient, project: str, photo: str, **body: Any):  # type: ignore[no-untyped-def]
    payload = {"photo_id": photo, "corners": PATCH, "tile_width_mm": 1200, "tile_height_mm": 600}
    return client.post(surfaces_url(project), json=payload | body)


def test_photos_can_be_tagged_with_the_walls_they_show(client: TestClient) -> None:
    project = create(client)["id"]
    pid = ready_photo(client, project)
    assert client.get(photos_url(project)).json()[0]["walls"] == []

    tagged = client.put(f"{photos_url(project)}/{pid}/walls", json={"walls": [2, 0, 2]})
    assert tagged.status_code == 200 and tagged.json()["walls"] == [0, 2]
    assert client.put(f"{photos_url(project)}/{pid}/walls", json={"walls": [64]}).status_code == 422


def test_a_surface_is_made_from_a_patch_and_served(client: TestClient) -> None:
    project = create(client)["id"]
    pid = ready_photo(client, project)

    made = new_surface(client, project, pid)
    assert made.status_code == 201, made.text
    body = made.json()
    assert body["width"] == 2 * body["height"]
    # The patch is wood brown; its average colour is kept for those who can't see it.
    r, g, b = (int(body["color"][i : i + 2], 16) for i in (1, 3, 5))
    assert r > g > b and abs(r - 160) < 25
    image = client.get(f"{surfaces_url(project)}/{body['id']}/image")
    assert image.status_code == 200 and image.headers["content-type"] == "image/jpeg"
    assert [s["id"] for s in client.get(surfaces_url(project)).json()] == [body["id"]]

    # A room can carry it as its floor; the fit engine ignores it.
    look = {
        "floor": {
            "color": body["color"],
            "texture_id": body["id"],
            "tile_width_mm": 1200,
            "tile_height_mm": 600,
        }
    }
    document = scene()
    document["room"]["look"] = look
    saved = client.put(
        f"/api/v1/projects/{project}/scene", json={"expected_revision": 1, "scene": document}
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["scene"]["room"]["look"]["floor"]["texture_id"] == body["id"]


@pytest.mark.parametrize(
    ("change", "status", "code"),
    [
        ({"corners": [[0.3, 0.4], [0.9, 0.9], [0.7, 0.4], [0.1, 0.9]]}, 422, "unusable_patch"),
        ({"corners": [[0.3, 0.4], [0.7, 0.4]]}, 422, None),
        ({"corners": [[1.5, 0], [1, 0], [1, 1], [0, 1]]}, 422, None),
        ({"tile_width_mm": 10}, 422, None),
    ],
    ids=["crossed", "two-corners", "outside-photo", "tiny-tile"],
)
def test_bad_patches_are_refused(
    client: TestClient, change: dict[str, Any], status: int, code: str | None
) -> None:
    project = create(client)["id"]
    pid = ready_photo(client, project)
    response = new_surface(client, project, pid, **change)
    assert response.status_code == status
    if code:
        assert response.json()["error"]["code"] == code


def test_a_photo_still_being_prepared_or_from_another_room_is_refused(client: TestClient) -> None:
    project, other_room = create(client)["id"], create(client, name="Study")["id"]
    processing = upload(client, project, floor_photo()).json()["id"]
    assert new_surface(client, project, processing).json()["error"]["code"] == "photo_not_ready"
    run_jobs(client)
    elsewhere = ready_photo(client, other_room)
    assert new_surface(client, project, elsewhere).status_code == 404


def test_the_surface_limit(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_surfaces_per_room=1)
    project = create(client)["id"]
    pid = ready_photo(client, project)
    assert new_surface(client, project, pid).status_code == 201
    assert new_surface(client, project, pid).json()["error"]["code"] == "surface_limit"


def test_nobody_else_can_see_or_make_surfaces(client: TestClient, make_client: MakeClient) -> None:
    project = create(client)["id"]
    pid = ready_photo(client, project)
    sid = new_surface(client, project, pid).json()["id"]
    other = make_client(uuid.uuid4())
    assert other.get(surfaces_url(project)).status_code == 404
    assert other.get(f"{surfaces_url(project)}/{sid}/image").status_code == 404
    assert other.delete(f"{surfaces_url(project)}/{sid}").status_code == 404
    assert new_surface(other, project, pid).status_code == 404
    walls = f"{photos_url(project)}/{pid}/walls"
    assert other.put(walls, json={"walls": [1]}).status_code == 404
    assert client.get(photos_url(project)).json()[0]["walls"] == []
    own = create(other)["id"]
    assert other.get(f"{surfaces_url(own)}/{sid}/image").status_code == 404


def test_surface_files_go_with_the_surface_its_photo_and_its_room(client: TestClient) -> None:
    project = create(client)["id"]
    first, second = ready_photo(client, project), ready_photo(client, project)
    a = uuid.UUID(new_surface(client, project, first).json()["id"])
    b = uuid.UUID(new_surface(client, project, second).json()["id"])
    c = uuid.UUID(new_surface(client, project, second).json()["id"])
    assert all(exists(client, keys.surface_key(s)) for s in (a, b, c))

    assert client.delete(f"{surfaces_url(project)}/{a}").status_code == 204
    run_jobs(client)
    assert not exists(client, keys.surface_key(a))

    assert client.delete(f"{photos_url(project)}/{second}").status_code == 204
    run_jobs(client)
    assert client.get(surfaces_url(project)).json() == []
    assert not exists(client, keys.surface_key(b)) and not exists(client, keys.surface_key(c))

    d = uuid.UUID(new_surface(client, project, first).json()["id"])
    assert client.delete(f"/api/v1/projects/{project}").status_code == 204
    run_jobs(client)
    assert not exists(client, keys.surface_key(d))


# ---------------------------------------------------------------- suggestions


def test_suggestions_are_off_by_default_and_say_why(client: TestClient) -> None:
    project = create(client)["id"]
    pid = ready_photo(client, project)
    state = client.get("/api/v1/room-suggestions").json()
    assert state["available"] is False and "paid service" in state["reason"]
    response = client.post(f"/api/v1/projects/{project}/room-suggestion", json={"photo_ids": [pid]})
    assert response.status_code == 409 and response.json()["error"]["code"] == "suggestions_off"


def test_the_test_service_gives_a_labelled_estimated_room(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), room_vision_provider="fixture")
    project = create(client)["id"]
    pid = ready_photo(client, project)
    assert client.get("/api/v1/room-suggestions").json()["test_service"] is True

    response = client.post(f"/api/v1/projects/{project}/room-suggestion", json={"photo_ids": [pid]})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["test_service"] is True and body["cost_cents"] == 0
    assert body["room"]["geometry_status"] == "estimated" and body["room"]["size_estimated"]
    assert [x["name"] for x in body["left_out"]] == ["Window 2"]
    # Nothing is saved: the room is unchanged until the user accepts the draft.
    assert (
        client.get(f"/api/v1/projects/{project}").json()["scene"]["room"]["size_estimated"] is False
    )
    assert client.get("/api/v1/room-suggestions").json()["used_this_month"] == 1


def test_suggestion_photos_must_be_ready_and_in_range(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), room_vision_provider="fixture", room_vision_max_photos=1)
    project = create(client)["id"]
    a, b = ready_photo(client, project), ready_photo(client, project)
    url = f"/api/v1/projects/{project}/room-suggestion"
    assert (
        client.post(url, json={"photo_ids": [a, b]}).json()["error"]["code"] == "suggestion_photos"
    )
    other = make_client(uuid.uuid4(), room_vision_provider="fixture")
    assert other.post(url, json={"photo_ids": [a]}).status_code == 404


class PaidStub:
    """A paid provider for the caps: no network, a fixed cost."""

    name = "anthropic"

    def __init__(self, worst: int, real: int, fail: bool = False) -> None:
        self.worst, self.real, self.fail, self.calls = worst, real, fail, 0

    def worst_case_microusd(self, photo_count: int) -> int:
        return self.worst

    def suggest(self, photos: list[bytes]) -> Suggestion:
        self.calls += 1
        if self.fail:
            raise SuggestionFailed("down", billed_microusd=self.worst)
        return Suggestion(FixtureProvider().suggest(photos).guess, self.real)


def room_spend(db: Any) -> int:
    return db.scalar(
        select(func.coalesce(func.sum(AssetSpend.cost_cents), 0)).where(
            AssetSpend.provider.startswith("room:")
        )
    )


def test_paid_suggestions_reserve_the_worst_case_and_keep_the_real_cost(
    make_client: MakeClient,
) -> None:
    user = uuid.uuid4()
    client = make_client(user)
    settings = client.app.state.settings  # type: ignore[attr-defined]
    project = uuid.UUID(create(client)["id"])
    pid = uuid.UUID(ready_photo(client, str(project)))
    factory = client.app.state.session_factory  # type: ignore[attr-defined]
    with factory() as db:
        before = room_spend(db)
        cap = before + 30
    capped = settings.model_copy(update={"room_vision_monthly_cap_cents": cap})

    with factory() as db:
        stub = PaidStub(worst=140_000, real=60_000)  # 14 cents reserved, 6 spent
        draft = service.suggest(db, capped, stub, store_of(client), user, project, [pid])
        assert draft.cost_cents == 6
    with factory() as db:
        assert room_spend(db) == before + 6
        # A failure that may have been billed counts at its worst case.
        with pytest.raises(SuggestionFailed):
            service.suggest(
                db, capped, PaidStub(140_000, 0, fail=True), store_of(client), user, project, [pid]
            )
    with factory() as db:
        assert room_spend(db) == before + 20
        # 20 spent + 14 reserved would pass the cap: refused before any call.
        blocked = PaidStub(140_000, 60_000)
        with pytest.raises(service.SuggestionLimit, match="budget"):
            service.suggest(db, capped, blocked, store_of(client), user, project, [pid])
        assert blocked.calls == 0


def test_a_user_monthly_limit_for_suggestions(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), room_vision_provider="fixture", room_vision_user_monthly=1)
    project = create(client)["id"]
    pid = ready_photo(client, project)
    url = f"/api/v1/projects/{project}/room-suggestion"
    assert client.post(url, json={"photo_ids": [pid]}).status_code == 200
    second = client.post(url, json={"photo_ids": [pid]})
    assert second.status_code == 429 and second.json()["error"]["code"] == "suggestion_limit"


def test_room_suggestions_do_not_use_up_the_3d_model_budget(make_client: MakeClient) -> None:
    client = make_client(
        uuid.uuid4(), room_vision_provider="fixture", asset_provider="fixture", asset_user_monthly=1
    )
    project = create(client)["id"]
    pid = ready_photo(client, project)
    assert (
        client.post(
            f"/api/v1/projects/{project}/room-suggestion", json={"photo_ids": [pid]}
        ).status_code
        == 200
    )
    assert client.get("/api/v1/models/generation").json()["used_this_month"] == 0
