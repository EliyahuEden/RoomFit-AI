"""The approval guarantees: nothing is written without the user's decision."""

import uuid
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from roomfit.db import proposals as proposal_store
from roomfit.db.models import Proposal, SceneRevision
from roomfit.geometry import SceneDocument
from roomfit.geometry.report import ValidationReport
from tests.api.conftest import create, desk, scene

MakeClient = Callable[..., TestClient]

# Two desks in the same place; moving "b" down the room fixes it.
OVERLAPPING = scene(desk("a"), desk("b"))


def move(item_id: str, x: float, y: float, rotation: int = 0) -> dict:
    return {
        "op": "move_item",
        "item_id": item_id,
        "x_mm": x,
        "y_mm": y,
        "rotation_deg": rotation,
    }


FIX = [move("b", 701, 2000)]
STILL_OVERLAPPING = [move("b", 901, 351)]


def room(client: TestClient, body: dict = OVERLAPPING) -> str:
    return create(client, body=body)["id"]


def base_url(project: str) -> str:
    return f"/api/v1/projects/{project}/proposals"


def propose(
    client: TestClient, project: str, operations: list = FIX, base: int = 1
) -> httpx2.Response:
    return client.post(
        base_url(project),
        json={"base_revision": base, "title": "Test change", "operations": operations},
    )


def proposed(client: TestClient, project: str, operations: list = FIX, base: int = 1) -> dict:
    response = propose(client, project, operations, base)
    assert response.status_code == 201, response.text
    return response.json()


def apply(
    client: TestClient, project: str, proposal: dict, expected: int = 1, accept: bool = False
) -> httpx2.Response:
    return client.post(
        f"{base_url(project)}/{proposal['id']}/apply",
        json={"expected_revision": expected, "accept_conflicts": accept},
    )


def reject(client: TestClient, project: str, proposal: dict) -> httpx2.Response:
    return client.post(f"{base_url(project)}/{proposal['id']}/reject")


def undo(client: TestClient, project: str, proposal: dict, expected: int) -> httpx2.Response:
    return client.post(
        f"{base_url(project)}/{proposal['id']}/undo", json={"expected_revision": expected}
    )


def save(client: TestClient, project: str, expected: int, body: dict) -> httpx2.Response:
    return client.put(
        f"/api/v1/projects/{project}/scene", json={"expected_revision": expected, "scene": body}
    )


def current(client: TestClient, project: str) -> dict:
    return client.get(f"/api/v1/projects/{project}").json()


def revisions(client: TestClient, project: str) -> list[int]:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        query = select(SceneRevision.revision).where(SceneRevision.project_id == uuid.UUID(project))
        return sorted(db.scalars(query))


def stored_proposals(client: TestClient, project: str) -> int:
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        query = select(func.count()).where(Proposal.project_id == uuid.UUID(project))
        return db.scalar(query) or 0


def error_code(response: httpx2.Response) -> str:
    return response.json()["error"]["code"]


# ---------------------------------------------------------------- proposing


def test_proposing_never_changes_the_room(client: TestClient) -> None:
    project = room(client)

    proposal = proposed(client, project)

    assert current(client, project)["scene"] == OVERLAPPING
    assert current(client, project)["revision"] == 1
    assert revisions(client, project) == [1]
    assert proposal["state"] == "pending"
    assert proposal["source"] == "manual"


def test_a_proposal_shows_what_changes_and_what_it_fixes(client: TestClient) -> None:
    project = room(client)

    proposal = proposed(client, project)

    [change] = proposal["changes"]
    assert (change["kind"], change["item_id"]) == ("moved", "b")
    assert (change["before"]["y_mm"], change["after"]["y_mm"]) == (351, 2000)
    assert proposal["base_report"]["status"] == "invalid"
    assert proposal["candidate_report"]["status"] == "partially_verified"
    assert [i["code"] for i in proposal["resolved"]] == ["item_overlap"]
    assert proposal["introduced"] == []
    fetched = client.get(f"{base_url(project)}/{proposal['id']}").json()
    assert fetched == proposal


def test_the_same_problem_at_a_new_size_is_neither_fixed_nor_new(client: TestClient) -> None:
    project = room(client)

    proposal = proposed(client, project, STILL_OVERLAPPING)

    assert proposal["resolved"] == [] and proposal["introduced"] == []
    assert proposal["candidate_report"]["status"] == "invalid"


# ---------------------------------------------------------------- applying


def test_apply_writes_exactly_one_revision(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    response = apply(client, project, proposal)

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["proposal"]["state"] == "applied"
    assert result["proposal"]["applied_revision"] == 2
    assert result["proposal"]["can_undo"] is True
    assert result["project"]["revision"] == 2
    assert result["project"]["scene"] == proposal["candidate_scene"]
    assert current(client, project)["scene"] == proposal["candidate_scene"]
    assert revisions(client, project) == [1, 2]


def test_retrying_apply_changes_nothing_more(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    first, retry = apply(client, project, proposal), apply(client, project, proposal)

    assert first.status_code == retry.status_code == 200
    assert retry.json()["project"]["revision"] == 2
    assert revisions(client, project) == [1, 2]


def test_a_late_retry_after_another_save_returns_a_matching_pair(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)
    apply(client, project, proposal)
    save(client, project, 2, scene(desk("later")))

    retry = apply(client, project, proposal).json()

    assert retry["project"]["revision"] == 3
    assert [i["id"] for i in retry["project"]["scene"]["items"]] == ["later"]
    assert revisions(client, project) == [1, 2, 3]


def test_many_simultaneous_applies_write_once(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda _: apply(client, project, proposal).status_code, range(8)))

    assert statuses == [200] * 8
    assert revisions(client, project) == [1, 2]


def test_two_proposals_on_one_version_cannot_both_apply(client: TestClient) -> None:
    project = room(client)
    both = [proposed(client, project), proposed(client, project, [move("a", 701, 2500)])]

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda p: apply(client, project, p), both))

    assert sorted(r.status_code for r in responses) == [200, 409]
    assert error_code(next(r for r in responses if r.status_code == 409)) == "proposal_stale"
    assert revisions(client, project) == [1, 2]


@pytest.mark.parametrize("attempt", range(8))
def test_apply_racing_a_save_loses_no_work(client: TestClient, attempt: int) -> None:
    project = room(client)
    proposal = proposed(client, project)
    manual = scene(desk("manual"))

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [
            pool.submit(apply, client, project, proposal),
            pool.submit(save, client, project, 1, manual),
        ]
        applied, saved = (job.result() for job in jobs)

    assert sorted([applied.status_code, saved.status_code]) == [200, 409]
    assert revisions(client, project) == [1, 2]
    winner = proposal["candidate_scene"] if applied.status_code == 200 else manual
    assert current(client, project)["scene"] == winner


def test_a_proposal_made_before_a_save_cannot_be_applied(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)
    save(client, project, 1, scene(desk("newer")))

    for expected in (1, 2):
        response = apply(client, project, proposal, expected=expected, accept=True)
        assert response.status_code == 409
        assert error_code(response) == "proposal_stale"

    assert current(client, project)["scene"] == scene(desk("newer"))
    [listed] = client.get(base_url(project)).json()
    assert listed["stale"] is True and listed["state"] == "pending"


def test_apply_needs_the_revision_the_user_reviewed(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    assert apply(client, project, proposal, expected=2).status_code == 409
    assert revisions(client, project) == [1]


def test_remaining_conflicts_must_be_accepted_explicitly(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project, STILL_OVERLAPPING)

    refused = apply(client, project, proposal)

    assert refused.status_code == 409
    assert error_code(refused) == "has_conflicts"
    assert "1 conflict." in refused.json()["error"]["message"]
    assert revisions(client, project) == [1]
    accepted = apply(client, project, proposal, accept=True).json()
    assert accepted["project"]["report"]["status"] == "invalid"


# Three desks apart; the rearrangement moves all three of the user's pieces.
SPREAD = scene(desk("a"), desk("b", x_mm=2101), desk("c", x_mm=701, y_mm=2000))
REARRANGE = [move("a", 3201, 351), move("b", 2101, 2000), move("c", 701, 1200)]


def test_a_rearrangement_must_be_confirmed_explicitly(client: TestClient) -> None:
    project = room(client, SPREAD)
    proposal = proposed(client, project, REARRANGE)
    assert proposal["disruptive"] is True
    # Design preferences are scored before and after, with the rule details.
    assert all(r["detail"] for r in proposal["design_after"]["rules"])

    refused = apply(client, project, proposal)
    assert refused.status_code == 409
    assert error_code(refused) == "is_disruptive"
    assert "3 pieces" in refused.json()["error"]["message"]
    assert revisions(client, project) == [1]

    confirmed = client.post(
        f"{base_url(project)}/{proposal['id']}/apply",
        json={"expected_revision": 1, "accept_disruptive": True},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert revisions(client, project) == [1, 2]


def test_a_small_change_needs_no_confirmation(client: TestClient) -> None:
    project = room(client, SPREAD)
    proposal = proposed(client, project, REARRANGE[:2])
    assert proposal["disruptive"] is False
    assert apply(client, project, proposal).status_code == 200


@pytest.mark.parametrize("value", ["true", 1, None])
def test_confirming_a_rearrangement_must_be_a_real_boolean(
    client: TestClient, value: object
) -> None:
    project = room(client, SPREAD)
    proposal = proposed(client, project, REARRANGE)
    response = client.post(
        f"{base_url(project)}/{proposal['id']}/apply",
        json={"expected_revision": 1, "accept_disruptive": value},
    )
    assert response.status_code == 422
    assert revisions(client, project) == [1]


@pytest.mark.parametrize("value", ["true", 1, None])
def test_accepting_conflicts_must_be_a_real_boolean(client: TestClient, value: object) -> None:
    project = room(client)
    proposal = proposed(client, project, STILL_OVERLAPPING)

    response = client.post(
        f"{base_url(project)}/{proposal['id']}/apply",
        json={"expected_revision": 1, "accept_conflicts": value},
    )

    assert response.status_code == 422
    assert revisions(client, project) == [1]


def test_apply_ignores_any_scene_the_client_sends(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    response = client.post(
        f"{base_url(project)}/{proposal['id']}/apply",
        json={"expected_revision": 1, "scene": scene()},
    )

    assert response.status_code == 422
    assert revisions(client, project) == [1]


# ---------------------------------------------------------------- rejecting


def test_a_rejected_proposal_can_never_be_applied(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    assert reject(client, project, proposal).json()["proposal"]["state"] == "rejected"
    assert reject(client, project, proposal).status_code == 200

    response = apply(client, project, proposal, accept=True)
    assert response.status_code == 409 and error_code(response) == "proposal_closed"
    assert undo(client, project, proposal, 1).status_code == 409
    assert revisions(client, project) == [1]


def test_an_applied_proposal_cannot_be_rejected(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)
    apply(client, project, proposal)

    assert error_code(reject(client, project, proposal)) == "proposal_closed"


# ---------------------------------------------------------------- undo


def test_undo_restores_the_exact_earlier_scene_and_keeps_history(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)
    apply(client, project, proposal)

    result = undo(client, project, proposal, 2).json()

    assert result["proposal"]["state"] == "undone"
    assert result["project"]["revision"] == 3
    assert result["project"]["scene"] == OVERLAPPING
    assert revisions(client, project) == [1, 2, 3]
    assert undo(client, project, proposal, 2).status_code == 200  # a retry
    assert revisions(client, project) == [1, 2, 3]
    assert apply(client, project, proposal, expected=3).status_code == 409


def test_undo_never_throws_away_later_work(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)
    apply(client, project, proposal)
    save(client, project, 2, scene(desk("later")))

    for expected in (2, 3):
        response = undo(client, project, proposal, expected)
        assert response.status_code == 409 and error_code(response) == "undo_unavailable"

    assert current(client, project)["scene"] == scene(desk("later"))
    [listed] = client.get(base_url(project)).json()
    assert listed["can_undo"] is False


def test_a_pending_proposal_cannot_be_undone(client: TestClient) -> None:
    project = room(client)
    proposal = proposed(client, project)

    assert undo(client, project, proposal, 1).status_code == 409
    assert revisions(client, project) == [1]


# ---------------------------------------------------------------- what operations may not do


ADD = {
    "op": "add_item",
    "item": {
        key: value
        for key, value in desk("new", x_mm=2500, y_mm=2500).items()
        # A suggestion can't set confirmation, locking or shopping details.
        if key not in ("dimension_source", "locked", "shopping")
    },
}
RESIZE = {
    "op": "set_dimensions",
    "item_id": "a",
    "width_mm": 1000,
    "depth_mm": 700,
    "height_mm": 750,
}


@pytest.mark.parametrize(
    "operation",
    [
        {"op": "add_item", "item": {**ADD["item"], "dimension_source": "user_confirmed"}},
        {"op": "add_item", "item": {**ADD["item"], "shopping": {"to_buy": True}}},
        {**RESIZE, "dimension_source": "user_confirmed"},
        {**move("a", 1, 1), "access": []},
        {**move("a", 1, 1), "dimension_source": "user_confirmed"},
        {"op": "set_rules", "rules": {"walkway_width_mm": None}},
        {"op": "set_room", "features_confirmed": True},
        {"op": "remove_obstacle", "obstacle_id": "o"},
        {"op": "set_access", "item_id": "a", "access": []},
    ],
    ids=lambda o: o["op"] + ":" + ",".join(sorted(o))[:40],
)
def test_operations_cannot_weaken_what_is_checked(client: TestClient, operation: dict) -> None:
    project = room(client)

    assert propose(client, project, [operation]).status_code == 422
    assert stored_proposals(client, project) == 0


@pytest.mark.parametrize("extra", [{"source": "agent"}, {"state": "applied"}])
def test_the_client_cannot_choose_source_or_state(client: TestClient, extra: dict) -> None:
    project = room(client)
    body = {"base_revision": 1, "title": "x", "operations": FIX, **extra}

    assert client.post(base_url(project), json=body).status_code == 422


def test_added_and_resized_furniture_is_unconfirmed(client: TestClient) -> None:
    project = room(client, scene(desk("a")))

    proposal = proposed(client, project, [ADD, RESIZE])

    sources = {i["id"]: i["dimension_source"] for i in proposal["candidate_scene"]["items"]}
    assert sources == {"a": "unconfirmed", "new": "unconfirmed"}
    flags = {(c["kind"], c["item_id"]): c["loses_confirmation"] for c in proposal["changes"]}
    assert flags == {("added", "new"): False, ("resized", "a"): True}
    assert [i["code"] for i in proposal["introduced"]] == ["dimensions_unconfirmed"]


def test_remove_is_shown_as_a_removal(client: TestClient) -> None:
    project = room(client)

    proposal = proposed(client, project, [{"op": "remove_item", "item_id": "b"}])

    [change] = proposal["changes"]
    assert (change["kind"], change["after"]) == ("removed", None)


@pytest.mark.parametrize(
    ("operations", "reason"),
    [
        ([move("ghost", 1, 1)], "no furniture"),
        ([{"op": "add_item", "item": {**ADD["item"], "id": "a"}}], "already used"),
        ([move("b", 701, 351)], "change nothing"),
        ([move("b", 701, 2000), move("b", 701, 351)], "change nothing"),
        ([{"op": "add_item", "item": {**ADD["item"], "kind": "rug"}}], "not be a valid room"),
        ([*FIX, move("ghost", 1, 1)], "no furniture"),
    ],
)
def test_invalid_operations_store_nothing(
    client: TestClient, operations: list, reason: str
) -> None:
    project = room(client)

    response = propose(client, project, operations)

    assert response.status_code == 422, response.text
    assert error_code(response) == "invalid_operation"
    assert reason in response.json()["error"]["message"]
    assert stored_proposals(client, project) == 0


@pytest.mark.parametrize("operations", [[], [move("b", 701, 2000)] * 51])
def test_operation_count_is_bounded(client: TestClient, operations: list) -> None:
    assert propose(client, room(client), operations).status_code == 422


def test_proposing_on_an_old_version_is_refused(client: TestClient) -> None:
    project = room(client)
    save(client, project, 1, scene(desk("a"), desk("b"), unit="m"))

    response = propose(client, project, base=1)

    assert response.status_code == 409 and error_code(response) == "proposal_stale"
    assert response.json()["error"]["current_revision"] == 2


def test_waiting_proposals_are_limited(client: TestClient) -> None:
    project = room(client)
    for n in range(20):
        proposed(client, project, [move("b", 701, 2000 + n)])

    response = propose(client, project)

    assert response.status_code == 409 and error_code(response) == "proposal_limit"


# ---------------------------------------------------------------- isolation


def test_another_user_cannot_see_or_decide_a_proposal(make_client: MakeClient) -> None:
    owner, other = make_client(uuid.uuid4()), make_client(uuid.uuid4())
    project = room(owner)
    proposal = proposed(owner, project)
    others_room = room(other)

    for target in (project, others_room):
        url = f"{base_url(target)}/{proposal['id']}"
        responses = [
            other.get(url),
            apply(other, target, proposal, accept=True),
            reject(other, target, proposal),
            undo(other, target, proposal, 1),
        ]
        assert [r.status_code for r in responses] == [404] * 4
    assert other.get(base_url(project)).status_code == 404
    assert propose(other, project).status_code == 404
    assert other.get(base_url(others_room)).json() == []
    assert owner.get(f"{base_url(project)}/{proposal['id']}").json()["state"] == "pending"
    assert revisions(owner, project) == [1]


@pytest.mark.parametrize("rival", ["reject", "apply_other"])
def test_a_decision_arriving_mid_apply_waits_for_it(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, rival: str
) -> None:
    """Forced timing. Without row locks, a user could be told "rejected" while the
    room changed anyway."""
    project = room(client)
    proposal = proposed(client, project)
    other = proposed(client, project, [move("a", 701, 2500)])
    real_validate = proposal_store.validate_scene
    pool = ThreadPoolExecutor(max_workers=1)
    started: list[Future[httpx2.Response]] = []

    def validate_while_a_rival_arrives(candidate: SceneDocument) -> ValidationReport:
        # Runs inside apply, after its checks and before it commits.
        if not started:
            if rival == "reject":
                started.append(pool.submit(reject, client, project, proposal))
            else:
                started.append(pool.submit(apply, client, project, other))
            # With the lock held, the rival cannot finish until apply commits.
            wait(started, timeout=1.0)
        return real_validate(candidate)

    monkeypatch.setattr(proposal_store, "validate_scene", validate_while_a_rival_arrives)

    applied = apply(client, project, proposal)
    rival_response = started[0].result(timeout=10)
    pool.shutdown()

    assert applied.status_code == 200, applied.text
    assert rival_response.status_code == 409, rival_response.text
    assert revisions(client, project) == [1, 2]
    states = {p["id"]: p["state"] for p in client.get(base_url(project)).json()}
    assert states == {proposal["id"]: "applied", other["id"]: "pending"}
