"""Per-client request limits: what they cover, what they leave alone, and how they recover."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from roomfit.api import ratelimit
from roomfit.api.ratelimit import API, SHARED, SIGN_IN, Policy, RateLimiter, policy_for

TOKEN = "A" * 43


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.mark.parametrize(
    ("path", "policy"),
    [
        ("/api/auth/login", SIGN_IN),
        ("/api/auth/callback", SIGN_IN),
        ("/api/auth/me", API),
        (f"/api/v1/shared/{TOKEN}", SHARED),
        ("/api/v1/projects", API),
        ("/api/v1/validate", API),
        ("/api/health", None),
        ("/docs", None),
    ],
)
def test_each_path_has_the_intended_limit(path: str, policy: Policy | None) -> None:
    assert policy_for(path) == policy


def test_a_burst_is_allowed_then_requests_refill_at_the_steady_rate() -> None:
    clock = Clock()
    limiter = RateLimiter(clock)
    policy = Policy("p", burst=3, per_second=0.5)

    assert [limiter.take(policy, "a") for _ in range(3)] == [0, 0, 0]
    assert limiter.take(policy, "a") == pytest.approx(2.0)
    clock.now += 2
    assert limiter.take(policy, "a") == 0
    assert limiter.take(policy, "a") > 0
    # Waiting longer never earns more than the burst.
    clock.now += 3600
    assert [limiter.take(policy, "a") for _ in range(3)] == [0, 0, 0]
    assert limiter.take(policy, "a") > 0


def test_clients_and_policies_have_separate_allowances() -> None:
    limiter = RateLimiter(Clock())
    one = Policy("one", burst=1, per_second=0.01)
    two = Policy("two", burst=1, per_second=0.01)

    assert limiter.take(one, "a") == 0 and limiter.take(one, "a") > 0
    assert limiter.take(one, "b") == 0
    assert limiter.take(two, "a") == 0


def test_refilled_clients_are_forgotten_when_many_are_tracked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ratelimit, "MAX_TRACKED", 10)
    clock = Clock()
    limiter = RateLimiter(clock)
    policy = Policy("p", burst=2, per_second=0.1)
    for n in range(10):
        limiter.take(policy, f"old-{n}")
    clock.now += 30  # long enough for those ten to refill

    limiter.take(policy, "busy")  # over the cap, so the refilled ones are dropped
    limiter.take(policy, "busy")
    limiter.take(policy, "new")

    assert len(limiter) == 2
    # Forgetting never hands a drained client a fresh allowance.
    assert limiter.take(policy, "busy") > 0


def frozen(client: TestClient) -> TestClient:
    """No refills during the test, however slow the machine."""
    client.app.state.rate_limiter._clock = lambda: 1000.0  # type: ignore[attr-defined]
    return client


def test_sign_in_is_refused_with_a_retry_time_after_the_burst(
    make_client: Callable[..., TestClient],
) -> None:
    # The callback shares the sign-in allowance and, without a sign-in cookie,
    # answers without contacting the provider.
    client = frozen(make_client())
    for _ in range(SIGN_IN.burst):
        assert client.get("/api/auth/callback", follow_redirects=False).status_code != 429

    response = client.get("/api/auth/callback", follow_redirects=False)

    assert response.status_code == 429
    assert response.json()["error"]["code"] == "rate_limited"
    assert int(response.headers["retry-after"]) >= 1
    assert response.headers["cache-control"] == "no-store"
    # Other parts of the API keep their own allowance.
    assert client.get("/api/auth/me").status_code != 429


def test_shared_links_are_limited_but_health_checks_are_not(
    make_client: Callable[..., TestClient],
) -> None:
    client = frozen(make_client())
    for _ in range(SHARED.burst):
        assert client.get(f"/api/v1/shared/{TOKEN}").status_code == 404
    assert client.get(f"/api/v1/shared/{TOKEN}").status_code == 429

    for _ in range(SHARED.burst + 5):
        assert client.get("/api/health").status_code == 200


def test_limits_can_only_be_turned_off_away_from_the_public(
    make_client: Callable[..., TestClient],
) -> None:
    client = make_client(rate_limits=False)
    for _ in range(SIGN_IN.burst + 5):
        assert client.get("/api/auth/callback", follow_redirects=False).status_code != 429


SECRET = "a-long-random-proxy-secret-of-40-characters"


def from_web(address: str, secret: str = SECRET) -> dict[str, str]:
    return {"x-roomfit-client-ip": address, "x-roomfit-proxy-secret": secret}


def test_visitors_are_told_apart_by_the_address_the_web_server_reports(
    make_client: Callable[..., TestClient],
) -> None:
    client = frozen(make_client(proxy_secret=SECRET))
    url = f"/api/v1/shared/{TOKEN}"
    for _ in range(SHARED.burst):
        client.get(url, headers=from_web("203.0.113.9"))

    assert client.get(url, headers=from_web("203.0.113.9")).status_code == 429
    assert client.get(url, headers=from_web("198.51.100.4")).status_code == 404


@pytest.mark.parametrize(
    "headers",
    [
        from_web("198.51.100.4", secret="guessed"),
        {"x-roomfit-client-ip": "198.51.100.4"},
        from_web("not-an-address"),
    ],
    ids=["wrong-secret", "no-secret", "bad-address"],
)
def test_a_reported_address_without_the_secret_is_ignored(
    make_client: Callable[..., TestClient], headers: dict[str, str]
) -> None:
    client = frozen(make_client(proxy_secret=SECRET))
    url = f"/api/v1/shared/{TOKEN}"
    for _ in range(SHARED.burst):
        client.get(url)

    # Still the same visitor (the connection's address), so still limited.
    assert client.get(url, headers=headers).status_code == 429
