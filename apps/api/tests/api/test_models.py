"""3D looks of saved pieces: owner-only, checked, capped, cleaned up, never faked."""

import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update

from roomfit.assets import keys
from roomfit.assets.fixture import box_glb
from roomfit.db.models import AssetSpend, Job
from tests.api.test_library import URL, add, add_photo
from tests.api.test_photos import exists, run_jobs

MakeClient = Callable[..., TestClient]
GLB = {"content-type": "model/gltf-binary"}
BUILT = {
    "fronts": "drawers",
    "columns": 2,
    "rows": 3,
    "base": "legs",
    "handle": "bar",
    "body_color": "#c9a57d",
}


@pytest.fixture(autouse=True)
def clean_queue_and_ledger(client: TestClient) -> None:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(Job))
        db.execute(delete(AssetSpend))
        db.commit()


def run_all_jobs(client: TestClient) -> None:
    """Runs every job, including checks scheduled for later."""
    factory = client.app.state.session_factory  # type: ignore[attr-defined]
    for _ in range(10):
        with factory() as db:
            db.execute(
                update(Job).where(Job.status == "queued").values(run_after=datetime.now(UTC))
            )
            db.commit()
        if run_jobs(client) == 0:
            return


def upload(client: TestClient, item: str, data: bytes | None = None, **headers: str) -> Any:
    return client.post(
        f"{URL}/{item}/model/glb",
        content=box_glb() if data is None else data,
        headers=headers or GLB,
    )


def test_an_uploaded_model_is_checked_stored_and_served_to_its_owner_only(
    make_client: MakeClient,
) -> None:
    owner, other = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    item = add(owner)["id"]

    response = upload(owner, item)
    assert response.status_code == 201, response.text
    model = response.json()
    assert model["source"] == "upload" and model["status"] == "ready"
    assert model["triangles"] == 12 and model["approved_at"] is None
    assert model["test_model"] is False

    file = owner.get(f"/api/v1/models/{model['id']}/file")
    assert file.status_code == 200 and file.content == box_glb()
    assert file.headers["content-type"] == "model/gltf-binary"
    # Every API response is no-store, private files included.
    assert file.headers["cache-control"] == "no-store"

    assert other.get(f"/api/v1/models/{model['id']}/file").status_code == 404
    assert other.get(f"{URL}/{item}/model").status_code == 404
    assert upload(other, item).status_code == 404
    assert owner.get(URL).json()[0]["model"]["id"] == model["id"]


@pytest.mark.parametrize(
    ("data", "headers", "status", "code"),
    [
        (b"not a model at all", GLB, 422, "unusable_model"),
        (None, {"content-type": "image/png"}, 415, "unsupported_model"),
    ],
)
def test_bad_uploads_are_refused(
    client: TestClient, data: bytes | None, headers: dict[str, str], status: int, code: str
) -> None:
    item = add(client)["id"]
    response = upload(client, item, data, **headers)
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert client.get(f"{URL}/{item}/model").status_code == 404


def test_an_upload_over_the_size_limit_is_refused(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_model_bytes=100)
    item = add(client)["id"]
    assert upload(client, item).status_code == 413


def test_a_built_model_keeps_the_choices_and_has_no_file(client: TestClient) -> None:
    item = add(client)["id"]
    response = client.post(f"{URL}/{item}/model/built", json=BUILT)
    assert response.status_code == 201, response.text
    model = response.json()
    assert model["source"] == "built" and model["params"]["rows"] == 3
    assert client.get(f"/api/v1/models/{model['id']}/file").status_code == 409

    bad = client.post(f"{URL}/{item}/model/built", json={**BUILT, "fronts": "open"})
    assert bad.status_code == 422  # open shelves have no handles


def test_a_new_model_replaces_the_old_one_and_its_file_is_deleted(client: TestClient) -> None:
    item = add(client)["id"]
    first = upload(client, item).json()
    client.post(f"{URL}/{item}/model/built", json=BUILT)
    run_all_jobs(client)
    assert not exists(client, keys.model_key(uuid.UUID(first["id"])))
    assert client.get(f"{URL}/{item}/model").json()["source"] == "built"


def test_approval_sets_the_front_and_confirms_the_size(client: TestClient) -> None:
    item = add(client, dimension_source="unconfirmed")["id"]
    upload(client, item)
    response = client.put(
        f"{URL}/{item}/model/approval",
        json={"front_deg": 90, "width_mm": 1250, "depth_mm": 610, "height_mm": 750},
    )
    assert response.status_code == 200, response.text
    piece = response.json()
    assert piece["width_mm"] == 1250 and piece["dimension_source"] == "user_confirmed"
    assert piece["model"]["front_deg"] == 90 and piece["model"]["approved_at"]

    bad = client.put(
        f"{URL}/{item}/model/approval",
        json={"front_deg": 45, "width_mm": 1250, "depth_mm": 610, "height_mm": 750},
    )
    assert bad.status_code == 422


def test_deleting_the_piece_or_the_model_deletes_the_file(client: TestClient) -> None:
    one, two = add(client)["id"], add(client, name="Second")["id"]
    first, second = upload(client, one).json(), upload(client, two).json()
    assert client.delete(f"{URL}/{one}/model").status_code == 204
    assert client.delete(f"{URL}/{two}").status_code == 204
    run_all_jobs(client)
    for model in (first, second):
        assert not exists(client, keys.model_key(uuid.UUID(model["id"])))
    assert client.delete(f"{URL}/{one}/model").status_code == 404


def test_generation_is_off_by_default_and_says_why(client: TestClient) -> None:
    status = client.get("/api/v1/models/generation").json()
    assert status["available"] is False and "paid service" in status["reason"]
    item = add(client)["id"]
    response = client.post(f"{URL}/{item}/model/generate")
    assert response.status_code == 409 and response.json()["error"]["code"] == "generation_off"


def test_the_test_service_makes_a_labelled_test_model(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), asset_provider="fixture")
    assert client.get("/api/v1/models/generation").json()["test_models"] is True
    item = add(client)["id"]
    assert client.post(f"{URL}/{item}/model/generate").json()["error"]["code"] == "photo_needed"

    add_photo(client, item)
    run_all_jobs(client)
    response = client.post(f"{URL}/{item}/model/generate")
    assert response.status_code == 202, response.text
    assert response.json()["status"] == "processing"
    run_all_jobs(client)

    model = client.get(f"{URL}/{item}/model").json()
    assert model["status"] == "ready" and model["source"] == "generated"
    assert model["test_model"] is True and model["triangles"] == 12


def test_paid_generation_stops_at_the_caps(make_client: MakeClient) -> None:
    client = make_client(
        uuid.uuid4(),
        asset_provider="meshy",
        asset_api_key="test-key",
        asset_monthly_cap_cents=100,
        asset_cost_cents=60,
        asset_user_monthly=5,
    )
    item = add(client)["id"]
    add_photo(client, item)
    run_jobs(client)
    first = client.post(f"{URL}/{item}/model/generate")
    assert first.status_code == 202
    # 60 + 60 would pass the 100 cent cap: refused before anything is started.
    second = client.post(f"{URL}/{item}/model/generate")
    assert second.status_code == 429 and "budget" in second.json()["error"]["message"]
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        # The queued paid start runs at most once.
        job = db.query(Job).filter(Job.kind == "start_model_generation").one()
        assert job.max_attempts == 1
        db.execute(delete(Job))
        db.commit()


def test_a_user_monthly_limit(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), asset_provider="fixture", asset_user_monthly=1)
    item = add(client)["id"]
    add_photo(client, item)
    run_all_jobs(client)
    assert client.post(f"{URL}/{item}/model/generate").status_code == 202
    over = client.post(f"{URL}/{item}/model/generate")
    assert over.status_code == 429 and "this month" in over.json()["error"]["message"]


def test_a_failed_generation_is_shown_as_failed(make_client: MakeClient) -> None:
    from roomfit.assets import jobs
    from roomfit.assets.providers import TaskState
    from roomfit.jobs.queue import run_once
    from tests.api.test_photos import store_of

    class Failing:
        name = "fixture"

        def start(self, image: bytes, content_type: str) -> str:
            return "t"

        def poll(self, task_id: str, max_bytes: int) -> TaskState:
            return TaskState("failed", message="The photo was too busy to model.")

    client = make_client(uuid.uuid4(), asset_provider="fixture")
    item = add(client)["id"]
    add_photo(client, item)
    run_all_jobs(client)
    client.post(f"{URL}/{item}/model/generate")
    factory = client.app.state.session_factory  # type: ignore[attr-defined]
    handlers = jobs.handlers(
        factory,
        store_of(client),
        Failing(),
        client.app.state.settings,
        sleep=lambda _: None,  # type: ignore[attr-defined]
    )
    for _ in range(5):
        with factory() as db:
            db.execute(
                update(Job).where(Job.status == "queued").values(run_after=datetime.now(UTC))
            )
            db.commit()
        if not run_once(factory, handlers):
            break
    model = client.get(f"{URL}/{item}/model").json()
    assert model["status"] == "failed" and model["failure"] == "The photo was too busy to model."
    assert client.get(f"/api/v1/models/{model['id']}/file").status_code == 409


def test_items_in_a_room_can_carry_a_model_look(client: TestClient) -> None:
    from tests.api.conftest import create, desk, scene

    look = {"asset_id": str(uuid.uuid4()), "kind": "built", "front_deg": 0, "params": BUILT}
    appearance = {"family_id": "four-leg-desk", "finish_id": "walnut", "model": look}
    room = create(client, body=scene(desk(appearance=appearance)))
    assert room["scene"]["items"][0]["appearance"]["model"]["params"]["rows"] == 3
    glb_with_params = {**look, "kind": "glb"}
    bad = client.post(
        "/api/v1/projects",
        json={
            "name": "x",
            "scene": scene(desk(appearance={**appearance, "model": glb_with_params})),
        },
    )
    assert bad.status_code == 422
