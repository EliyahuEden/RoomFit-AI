"""The Meshy adapter, against recorded-style responses only. No real call is made."""

import json

import httpx2
import pytest

from roomfit.assets.fixture import box_glb
from roomfit.assets.providers import (
    GENERAL_FAILURE,
    MeshyProvider,
    ProviderError,
    ProviderUnreachable,
    build_provider,
    why_off,
)
from roomfit.config import Settings

BASE = "https://meshy.test"


class Recorder:
    def __init__(self, routes: dict[str, httpx2.Response]) -> None:
        self.routes = routes
        self.requests: list[httpx2.Request] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        key = f"{request.method} {request.url}"
        return self.routes[key]


def meshy(routes: dict[str, httpx2.Response]) -> tuple[MeshyProvider, Recorder]:
    recorder = Recorder(routes)
    client = httpx2.Client(transport=httpx2.MockTransport(recorder))
    return MeshyProvider("test-key", BASE, client), recorder


def test_start_sends_the_photo_in_the_body_and_returns_the_task() -> None:
    provider, recorder = meshy(
        {f"POST {BASE}/openapi/v2/image-to-3d": httpx2.Response(202, json={"id": "task-1"})}
    )
    assert provider.start(b"\xff\xd8\xffphoto", "image/jpeg") == "task-1"
    request = recorder.requests[0]
    body = json.loads(request.content)
    assert request.headers["authorization"] == "Bearer test-key"
    assert body["image_url"].startswith("data:image/jpeg;base64,")
    assert body["target_formats"] == ["glb"]
    assert body["texture_model"] == "meshy-7" and body["ai_model"] == "meshy-7.1"


@pytest.mark.parametrize(
    ("status", "reason"), [(402, "no credit"), (429, "busy"), (400, "refused")]
)
def test_a_refused_start_says_why(status: int, reason: str) -> None:
    provider, _ = meshy(
        {f"POST {BASE}/openapi/v2/image-to-3d": httpx2.Response(status, json={"message": "x"})}
    )
    with pytest.raises(ProviderError, match=reason):
        provider.start(b"photo", "image/jpeg")


def test_polling_downloads_the_glb_without_sending_the_key() -> None:
    url = "https://assets.meshy.test/model.glb?Expires=1"
    provider, recorder = meshy(
        {
            f"GET {BASE}/openapi/v2/tasks/task-1": httpx2.Response(
                200,
                json={
                    "id": "task-1",
                    "status": "SUCCEEDED",
                    "output": {"model_urls": {"glb": url}},
                },
            ),
            f"GET {url}": httpx2.Response(200, content=box_glb()),
        }
    )
    state = provider.poll("task-1", 1_000_000)
    assert state.status == "succeeded" and state.glb == box_glb()
    assert "authorization" not in recorder.requests[1].headers


def test_pending_failed_and_unreachable() -> None:
    provider, _ = meshy(
        {
            f"GET {BASE}/openapi/v2/tasks/a": httpx2.Response(200, json={"status": "IN_PROGRESS"}),
            f"GET {BASE}/openapi/v2/tasks/b": httpx2.Response(
                200, json={"status": "FAILED", "task_error": {"code": "image_too_complex"}}
            ),
            f"GET {BASE}/openapi/v2/tasks/c": httpx2.Response(
                200, json={"status": "FAILED", "task_error": {"code": "server_error"}}
            ),
            f"GET {BASE}/openapi/v2/tasks/d": httpx2.Response(503),
        }
    )
    assert provider.poll("a", 100).status == "pending"
    assert "too busy" in (provider.poll("b", 100).message or "")
    assert provider.poll("c", 100).message == GENERAL_FAILURE
    with pytest.raises(ProviderUnreachable):
        provider.poll("d", 100)


def test_a_model_too_large_is_a_failure() -> None:
    url = "https://assets.meshy.test/big.glb"
    provider, _ = meshy(
        {
            f"GET {BASE}/openapi/v2/tasks/t": httpx2.Response(
                200, json={"status": "SUCCEEDED", "output": {"model_urls": {"glb": url}}}
            ),
            f"GET {url}": httpx2.Response(200, content=b"x" * 500),
        }
    )
    state = provider.poll("t", 100)
    assert state.status == "failed" and "too large" in (state.message or "")


def test_generation_is_off_until_a_key_and_a_cap_are_set() -> None:
    assert "isn't turned on" in (why_off(Settings(env="test")) or "")
    assert "API key" in (why_off(Settings(env="test", asset_provider="meshy")) or "")
    keyed = Settings(env="test", asset_provider="meshy", asset_api_key="k")  # type: ignore[arg-type]
    assert "spending cap" in (why_off(keyed) or "")
    capped = Settings(
        env="test",
        asset_provider="meshy",
        asset_api_key="k",
        asset_monthly_cap_cents=500,  # type: ignore[arg-type]
    )
    assert why_off(capped) is None and isinstance(build_provider(capped), MeshyProvider)


def test_the_test_service_is_never_used_on_a_public_site() -> None:
    public = Settings(env="production", asset_provider="fixture")
    assert why_off(public) is not None and build_provider(public) is None
