"""The admin view: only listed accounts, counts and shapes only, and unexpected errors recorded."""

import uuid
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from roomfit.db.models import AssetSpend, ErrorEvent, LlmCall
from tests.agent.stub_api import StubAPI
from tests.api.conftest import ORIGIN, create
from tests.api.test_assistant import BODY, GOOD, Executor, finished

MakeClient = Callable[..., TestClient]
ADMIN = uuid.UUID("00000000-0000-4000-8000-00000000ad01")
ROUTES = ["/api/v1/admin/overview", "/api/v1/admin/errors", "/api/v1/admin/assistant-runs"]


@pytest.fixture
def admin(make_client: MakeClient) -> TestClient:
    client = make_client(ADMIN, admin_user_ids=[str(ADMIN)], llm_monthly_cost_cap_usd="100")
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(ErrorEvent))
        db.execute(delete(LlmCall))
        db.commit()
    return client


@pytest.mark.parametrize("route", ROUTES)
def test_other_accounts_get_a_plain_not_found(make_client: MakeClient, route: str) -> None:
    someone = make_client(uuid.uuid4(), admin_user_ids=[str(ADMIN)])
    response = someone.get(route)
    assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"
    assert make_client(admin_user_ids=[str(ADMIN)]).get(route).status_code == 401


def test_the_overview_counts_and_shows_the_monthly_spend(admin: TestClient) -> None:
    create(admin)

    body = admin.get("/api/v1/admin/overview").json()

    rooms = next(c for c in body["counts"] if c["label"] == "Rooms")
    assert rooms["total"] >= 1 and rooms["last_7_days"] >= 1
    assert body["assistant_monthly_cap_usd"] == 100.0
    assert body["errors_last_24_hours"] == 0


def test_assistant_runs_show_steps_and_cost_but_not_what_was_asked(admin: TestClient) -> None:
    stub = StubAPI(list(GOOD))
    admin.app.state.model_provider = stub.provider()  # type: ignore[attr-defined]
    admin.app.state.agent_executor = Executor()  # type: ignore[attr-defined]
    project = create(admin, body=BODY)["id"]
    finished(admin, project, text="A private request about my bedroom")

    response = admin.get("/api/v1/admin/assistant-runs")

    [run] = [r for r in response.json() if r["steps"]][:1]
    assert [s["tool"] for s in run["steps"]][:2] == ["get_room_scene", "move_furniture"]
    assert run["status"] and run["cost_usd"] is not None
    assert "private request" not in response.text
    assert "Second desk" not in response.text


def test_unexpected_errors_are_recorded_by_place_without_request_data(
    admin: TestClient,
) -> None:
    app = admin.app

    def boom(secret: str) -> None:
        raise RuntimeError(f"failed with {secret}")

    app.router.add_api_route("/api/v1/test-boom/{secret}", boom, methods=["GET"])  # type: ignore[attr-defined]
    raw = TestClient(app, headers={"origin": ORIGIN}, raise_server_exceptions=False)

    response = raw.get("/api/v1/test-boom/hunter2")

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "server_error"
    assert "hunter2" not in response.text
    with app.state.session_factory() as db:  # type: ignore[attr-defined]
        [event] = db.scalars(select(ErrorEvent)).all()
    assert (event.method, event.route, event.error_type) == (
        "GET",
        "/api/v1/test-boom/{secret}",
        "RuntimeError",
    )
    [row] = admin.get("/api/v1/admin/errors").json()
    assert row["count"] == 1 and "hunter2" not in str(row)
    assert admin.get("/api/v1/admin/overview").json()["errors_last_24_hours"] == 1
    raw.close()


def test_the_account_page_can_show_your_id(admin: TestClient, make_client: MakeClient) -> None:
    me = admin.get("/api/auth/me").json()
    assert (me["id"], me["is_admin"]) == (str(ADMIN), True)
    someone = make_client(uuid.uuid4(), admin_user_ids=[str(ADMIN)])
    assert someone.get("/api/auth/me").json()["is_admin"] is False


def test_the_overview_shows_paid_services_against_their_caps(make_client: MakeClient) -> None:
    admin = make_client(
        ADMIN,
        admin_user_ids=[str(ADMIN)],
        asset_provider="fixture",
        asset_monthly_cap_cents=500,
        asset_user_monthly=3,
        room_vision_monthly_cap_cents=200,
    )

    def services() -> dict[str, dict[str, Any]]:
        body = admin.get("/api/v1/admin/overview").json()
        return {s["name"]: s for s in body["paid_services"]}

    before = services()
    with admin.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.add(AssetSpend(user_id=None, provider="meshy", cost_cents=60))
        db.add(AssetSpend(user_id=None, provider="room:anthropic", cost_cents=14))
        db.commit()
    after = services()

    models, rooms = after["3D models from photos"], after["Rooms suggested from photos"]
    assert models["provider"] == "fixture" and models["paid"] is False
    assert rooms["provider"] == "disabled" and rooms["paid"] is False
    assert models["monthly_cap_usd"] == 5.0 and models["per_account_monthly"] == 3
    assert rooms["monthly_cap_usd"] == 2.0
    # Each service counts only its own spending.
    for name, cost in [("3D models from photos", 0.6), ("Rooms suggested from photos", 0.14)]:
        assert after[name]["uses_this_month"] == before[name]["uses_this_month"] + 1
        spent = after[name]["spent_this_month_usd"] - before[name]["spent_this_month_usd"]
        assert round(spent, 2) == cost
