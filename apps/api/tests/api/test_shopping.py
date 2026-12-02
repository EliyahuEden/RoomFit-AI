"""Shopping details and the room's budget: kept exactly, checked, ignored by the engine."""

import pytest
from fastapi.testclient import TestClient

from tests.api.conftest import create, desk, scene


def test_prices_and_the_budget_are_kept_exactly(client: TestClient) -> None:
    body = {
        **scene(desk(shopping={"to_buy": True, "price_cents": 24999})),
        "budget": {"currency": "EUR", "amount_cents": 150000},
    }
    project = create(client, body=body)

    saved = client.get(f"/api/v1/projects/{project['id']}").json()

    assert saved["scene"]["items"][0]["shopping"] == {"to_buy": True, "price_cents": 24999}
    assert saved["scene"]["budget"] == {"currency": "EUR", "amount_cents": 150000}


def test_shopping_details_never_change_what_fits(client: TestClient) -> None:
    plain = create(client, body=scene(desk()))
    shopping = create(client, body=scene(desk(shopping={"to_buy": True, "price_cents": 1})))
    assert plain["report"] == shopping["report"]


@pytest.mark.parametrize(
    "change",
    [
        {"items": [desk(shopping={"to_buy": True, "price_cents": -1})]},
        {"items": [desk(shopping={"to_buy": True, "price_cents": 10.5})]},
        {"items": [desk(shopping={"to_buy": "yes"})]},
        {"budget": {"currency": "euro", "amount_cents": 1}},
        {"budget": {"currency": "EUR", "amount_cents": 10**12}},
    ],
    ids=["negative", "fraction", "not-bool", "currency", "huge"],
)
def test_bad_shopping_details_are_refused(client: TestClient, change: dict) -> None:
    response = client.post("/api/v1/projects", json={"name": "x", "scene": {**scene(), **change}})
    assert response.status_code == 422
