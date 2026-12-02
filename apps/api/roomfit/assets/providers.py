"""Services that turn a photo of a piece into a 3D model.

Three kinds, picked by ROOMFIT_ASSET_PROVIDER:

- `disabled` (the default): generation is off and the app says so.
- `fixture`: returns a small test box at once. Never available when serving
  the public, and its models are labelled as test models.
- `meshy`: Meshy's API v2 (docs/09-image-to-3d.md). Off unless a key and a
  monthly cap are set. Each started task is paid for, so a start is never retried.

Like the assistant's clients, a provider takes its address and key explicitly
and never reads the machine's environment.
"""

import base64
from dataclasses import dataclass
from typing import Literal, Protocol
from urllib.parse import urlsplit

import httpx2

from roomfit.assets.fixture import box_glb
from roomfit.config import Settings, serves_the_public


class ProviderError(Exception):
    """The service refused or failed. The message is safe to show the user."""


class ProviderUnreachable(Exception):
    """A temporary problem: retrying later can help. Never raised by `start`."""


@dataclass(frozen=True)
class TaskState:
    status: Literal["pending", "succeeded", "failed"]
    glb: bytes | None = None
    message: str | None = None


class AssetProvider(Protocol):
    name: str

    def start(self, image: bytes, content_type: str) -> str:
        """Starts a paid task and returns its id. Raises ProviderError."""

    def poll(self, task_id: str, max_bytes: int) -> TaskState:
        """The task's state; on success, the model's bytes."""


class FixtureProvider:
    name = "fixture"

    def start(self, image: bytes, content_type: str) -> str:
        return "fixture-task"

    def poll(self, task_id: str, max_bytes: int) -> TaskState:
        return TaskState("succeeded", glb=box_glb())


# Meshy's task errors, in words for the user. Anything else gets the general one.
_MESHY_ERRORS = {
    "image_too_complex": "The photo was too busy to model. Try one of the piece alone.",
    "moderation_blocked": "The service refused this photo.",
}
GENERAL_FAILURE = "The 3D model couldn't be made from this photo. Try a clearer photo."


class MeshyProvider:
    """Meshy API v2: POST /openapi/v2/image-to-3d, then GET /openapi/v2/tasks/{id}."""

    name = "meshy"

    def __init__(self, api_key: str, base_url: str, http_client: httpx2.Client | None = None):
        self._key = api_key
        self._base = base_url.rstrip("/")
        self._client = http_client or httpx2.Client(timeout=30, follow_redirects=False)

    def _headers(self) -> dict[str, str]:
        return {"authorization": f"Bearer {self._key}"}

    def start(self, image: bytes, content_type: str) -> str:
        body = {
            # The photo travels in the request, so it never needs a public link.
            "image_url": f"data:{content_type};base64,{base64.b64encode(image).decode()}",
            "ai_model": "meshy-7.1",
            "should_texture": True,
            "texture_model": "meshy-7",
            "texture_resolution": "2k",
            "target_formats": ["glb"],
            "should_remesh": True,
            "topology": "triangle",
            "target_polycount": 30_000,
            "origin_at": "bottom",
        }
        try:
            response = self._client.post(
                f"{self._base}/openapi/v2/image-to-3d", json=body, headers=self._headers()
            )
        except httpx2.HTTPError as error:
            raise ProviderError("The 3D service couldn't be reached. Try again later.") from error
        if response.status_code == 402:
            raise ProviderError("The 3D service has no credit left. Ask the site owner.")
        if response.status_code == 429:
            raise ProviderError("The 3D service is busy. Try again in a few minutes.")
        if response.status_code >= 300:
            raise ProviderError(
                f"The 3D service refused the request (HTTP {response.status_code})."
            )
        try:
            task_id = response.json()["id"]
        except (ValueError, KeyError, TypeError) as error:
            raise ProviderError("The 3D service sent an answer RoomFit can't read.") from error
        if not isinstance(task_id, str) or not task_id or len(task_id) > 100:
            raise ProviderError("The 3D service sent an answer RoomFit can't read.")
        return task_id

    def poll(self, task_id: str, max_bytes: int) -> TaskState:
        try:
            response = self._client.get(
                f"{self._base}/openapi/v2/tasks/{task_id}", headers=self._headers()
            )
        except httpx2.HTTPError as error:
            raise ProviderUnreachable(type(error).__name__) from error
        if response.status_code == 429 or response.status_code >= 500:
            raise ProviderUnreachable(f"HTTP {response.status_code}")
        if response.status_code >= 300:
            return TaskState("failed", message=GENERAL_FAILURE)
        try:
            task = response.json()
            status = task["status"]
        except (ValueError, KeyError, TypeError):
            raise ProviderUnreachable("unreadable task") from None
        if status in ("PENDING", "IN_PROGRESS"):
            return TaskState("pending")
        if status != "SUCCEEDED":
            problem = task.get("task_error") or {}
            code = problem.get("code") if isinstance(problem, dict) else None
            return TaskState("failed", message=_MESHY_ERRORS.get(str(code), GENERAL_FAILURE))
        try:
            url = task["output"]["model_urls"]["glb"]
        except (KeyError, TypeError):
            return TaskState("failed", message=GENERAL_FAILURE)
        glb = self._download(str(url), max_bytes)
        if glb is None:
            return TaskState("failed", message="The model made was too large to use.")
        return TaskState("succeeded", glb=glb)

    def _download(self, url: str, max_bytes: int) -> bytes | None:
        if urlsplit(url).scheme != "https":
            raise ProviderUnreachable("model address is not https")
        chunks: list[bytes] = []
        size = 0
        try:
            # The signed file address may redirect to a CDN; never send our key there.
            with self._client.stream("GET", url, follow_redirects=True) as response:
                if response.status_code >= 300:
                    raise ProviderUnreachable(f"model download HTTP {response.status_code}")
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > max_bytes:
                        return None
                    chunks.append(chunk)
        except httpx2.HTTPError as error:
            raise ProviderUnreachable(type(error).__name__) from error
        return b"".join(chunks)

    def close(self) -> None:
        self._client.close()


def why_off(settings: Settings) -> str | None:
    """Why generation is off, in words for the user; None when it is on."""
    if settings.asset_provider == "disabled":
        return "Making 3D models from photos uses a paid service, and it isn't turned on."
    if settings.asset_provider == "fixture":
        return (
            "The test model service can't be used on a public site."
            if serves_the_public(settings)
            else None
        )
    if not settings.asset_api_key.get_secret_value():
        return "The 3D service has no API key set."
    if settings.asset_monthly_cap_cents <= 0:
        return "The 3D service has no monthly spending cap set."
    return None


def build_provider(settings: Settings) -> AssetProvider | None:
    if why_off(settings) is not None:
        return None
    if settings.asset_provider == "fixture":
        return FixtureProvider()
    return MeshyProvider(settings.asset_api_key.get_secret_value(), settings.asset_api_base_url)
