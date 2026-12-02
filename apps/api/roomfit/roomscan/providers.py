"""Stage B of photos to room: a vision model suggests walls, openings and colours.

The suggestion is a guess. It opens as an *estimated* room for the user to
correct and measure; it never sets a room's size on its own (docs/10).

Providers:
- none: off (the default);
- fixture: a fixed, labelled test suggestion, for test environments only;
- anthropic: the Claude API through the official SDK, with the key and the
  address always passed explicitly, no automatic retries, and a structured
  output schema so the reply is plain data. Tested against recorded replies only.
"""

import base64
import io
import json
from dataclasses import dataclass
from typing import Annotated, Any, Literal, Protocol, cast

import anthropic
import httpx2
from PIL import Image
from pydantic import BaseModel, Field, ValidationError

from roomfit.agent.pricing import cost_microusd, worst_case_microusd
from roomfit.agent.provider import Usage
from roomfit.config import Settings, serves_the_public

OFFICIAL_BASE_URL = "https://api.anthropic.com"
# Photos are made smaller before sending, so each costs at most about 1,600
# input tokens (the API's own limit for an image is about 1.15 megapixels).
MAX_IMAGE_PIXELS = 1_150_000
TOKENS_PER_IMAGE = 1_600
PROMPT_TOKENS = 1_500

PROMPT = """These are photos of one room, taken by the person who lives there.
Suggest the room's floor outline, ceiling height, doors and windows, and the
main colours of the walls and floor.

- Give the outline as corners in millimetres, going around the room, with
  the first corner at (0, 0). Use straight walls; most rooms have 4 corners.
- Sizes are guesses from typical furniture, doors (about 800 mm wide and
  2000 mm high) and ceilings (about 2500 mm). Say what you based them on.
- Wall i runs from corner i to corner i+1 (the last wall closes the outline).
  offset_mm is measured from corner i along that wall.
- Only include doors and windows you can see. Do not invent any.
- Colours are hex like #d9ccbb.
- Put anything uncertain in notes, in short plain sentences."""

Mm = Annotated[int, Field(ge=0, le=100_000)]


class GuessedOpening(BaseModel):
    kind: Literal["door", "window"]
    wall_index: Annotated[int, Field(ge=0, le=63)]
    offset_mm: Mm
    width_mm: Mm
    height_mm: Mm
    sill_height_mm: Mm = 0


class RoomGuess(BaseModel):
    corners_mm: Annotated[list[tuple[Mm, Mm]], Field(min_length=3, max_length=24)]
    ceiling_height_mm: Mm
    openings: Annotated[list[GuessedOpening], Field(max_length=20)]
    wall_color: str | None = None
    floor_color: str | None = None
    notes: Annotated[list[Annotated[str, Field(max_length=300)]], Field(max_length=10)] = []


# The schema the model must answer in. Kept by hand so it stays within what
# structured outputs accept (no numeric bounds; checked by RoomGuess after).
GUESS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "corners_mm",
        "ceiling_height_mm",
        "openings",
        "wall_color",
        "floor_color",
        "notes",
    ],
    "properties": {
        "corners_mm": {
            "type": "array",
            "items": {"type": "array", "items": {"type": "integer"}},
        },
        "ceiling_height_mm": {"type": "integer"},
        "openings": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": [
                    "kind",
                    "wall_index",
                    "offset_mm",
                    "width_mm",
                    "height_mm",
                    "sill_height_mm",
                ],
                "properties": {
                    "kind": {"type": "string", "enum": ["door", "window"]},
                    "wall_index": {"type": "integer"},
                    "offset_mm": {"type": "integer"},
                    "width_mm": {"type": "integer"},
                    "height_mm": {"type": "integer"},
                    "sill_height_mm": {"type": "integer"},
                },
            },
        },
        "wall_color": {"type": ["string", "null"]},
        "floor_color": {"type": ["string", "null"]},
        "notes": {"type": "array", "items": {"type": "string"}},
    },
}


class SuggestionFailed(Exception):
    """The service didn't give a usable suggestion. The message is for the user."""

    def __init__(self, message: str, *, billed_microusd: int = 0) -> None:
        super().__init__(message)
        self.billed_microusd = billed_microusd


@dataclass(frozen=True)
class Suggestion:
    guess: RoomGuess
    cost_microusd: int


class RoomVisionProvider(Protocol):
    name: str

    def worst_case_microusd(self, photo_count: int) -> int: ...

    def suggest(self, photos: list[bytes]) -> Suggestion: ...


class FixtureProvider:
    """A fixed suggestion for tests: a 4 x 3.5 m room with a door and a window."""

    name = "fixture"

    def worst_case_microusd(self, photo_count: int) -> int:
        return 0

    def suggest(self, photos: list[bytes]) -> Suggestion:
        return Suggestion(
            RoomGuess(
                corners_mm=[(0, 0), (4000, 0), (4000, 3500), (0, 3500)],
                ceiling_height_mm=2500,
                openings=[
                    GuessedOpening(
                        kind="door", wall_index=3, offset_mm=300, width_mm=800, height_mm=2000
                    ),
                    GuessedOpening(
                        kind="window",
                        wall_index=0,
                        offset_mm=1500,
                        width_mm=1200,
                        height_mm=1200,
                        sill_height_mm=900,
                    ),
                    # A window that can't fit, so the "left out" list is exercised.
                    GuessedOpening(
                        kind="window",
                        wall_index=1,
                        offset_mm=3000,
                        width_mm=1500,
                        height_mm=1200,
                        sill_height_mm=900,
                    ),
                ],
                wall_color="#e9e2d6",
                floor_color="#a17c57",
                notes=["This is the test service: a fixed room, not read from your photos."],
            ),
            0,
        )


class AnthropicRoomProvider:
    name = "anthropic"

    def __init__(
        self,
        api_key: str,
        model: str,
        max_output_tokens: int,
        timeout_seconds: float,
        base_url: str = OFFICIAL_BASE_URL,
        http_client: httpx2.Client | None = None,
    ) -> None:
        self.model = model
        self.max_output_tokens = max_output_tokens
        self._client = anthropic.Anthropic(
            api_key=api_key,
            base_url=base_url,
            max_retries=0,
            timeout=timeout_seconds,
            http_client=http_client,
        )

    def worst_case_microusd(self, photo_count: int) -> int:
        bound = photo_count * TOKENS_PER_IMAGE + PROMPT_TOKENS
        return worst_case_microusd(self.model, bound, self.max_output_tokens)

    def suggest(self, photos: list[bytes]) -> Suggestion:
        content: list[dict[str, Any]] = [
            {
                "type": "image",
                "source": {"type": "base64", "media_type": "image/jpeg", "data": _smaller(p)},
            }
            for p in photos
        ]
        content.append({"type": "text", "text": PROMPT})
        try:
            reply = cast(Any, self._client.messages).create(
                model=self.model,
                max_tokens=self.max_output_tokens,
                messages=[{"role": "user", "content": content}],
                output_config={"format": {"type": "json_schema", "schema": GUESS_SCHEMA}},
            )
        except anthropic.APIStatusError as error:
            # A refusal before processing (4xx) isn't billed; a server error may be.
            billed = self.worst_case_microusd(len(photos)) if error.status_code >= 500 else 0
            raise SuggestionFailed(
                _status_message(error.status_code), billed_microusd=billed
            ) from error
        except anthropic.APIError as error:
            # A timeout or a lost connection may still have been processed and
            # billed; count it as the most it could cost.
            message = (
                "The suggestion service took too long. Try again with fewer photos."
                if isinstance(error, anthropic.APITimeoutError)
                else "The suggestion service can't be reached right now."
            )
            raise SuggestionFailed(
                message, billed_microusd=self.worst_case_microusd(len(photos))
            ) from error

        try:
            usage = Usage(
                input_tokens=reply.usage.input_tokens,
                output_tokens=reply.usage.output_tokens,
                cache_read_tokens=reply.usage.cache_read_input_tokens or 0,
                cache_write_tokens=reply.usage.cache_creation_input_tokens or 0,
            )
            stop_reason = reply.stop_reason
            text = "".join(block.text for block in reply.content if block.type == "text")
        except (AttributeError, TypeError) as error:
            raise SuggestionFailed(
                "The suggestion service gave an answer RoomFit can't read.",
                billed_microusd=self.worst_case_microusd(len(photos)),
            ) from error
        cost = cost_microusd(self.model, usage)
        if stop_reason == "refusal":
            raise SuggestionFailed(
                "The suggestion service declined these photos.", billed_microusd=cost
            )
        if stop_reason == "max_tokens":
            raise SuggestionFailed(
                "The suggestion was cut short. Try again with fewer photos.", billed_microusd=cost
            )
        try:
            guess = RoomGuess.model_validate(json.loads(text))
        except (ValueError, ValidationError) as error:
            raise SuggestionFailed(
                "The suggestion service gave an answer RoomFit can't read.", billed_microusd=cost
            ) from error
        return Suggestion(guess, cost)


def _status_message(status: int) -> str:
    if status in (401, 403):
        return "The suggestion service refused the API key."
    if status == 429:
        return "The suggestion service is busy or out of credit. Try again later."
    if status == 413:
        return "The photos are too large for the suggestion service."
    return "The suggestion service had a problem. Try again later."


def _smaller(photo: bytes) -> str:
    image = Image.open(io.BytesIO(photo)).convert("RGB")
    pixels = image.width * image.height
    if pixels > MAX_IMAGE_PIXELS:
        scale = (MAX_IMAGE_PIXELS / pixels) ** 0.5
        image = image.resize(
            (max(1, int(image.width * scale)), max(1, int(image.height * scale))),
            Image.Resampling.LANCZOS,
        )
    out = io.BytesIO()
    image.save(out, "JPEG", quality=85)
    return base64.b64encode(out.getvalue()).decode("ascii")


def why_off(settings: Settings) -> str | None:
    """Why suggestions are off, in words for the user; None when they are on."""
    if settings.room_vision_provider == "disabled":
        return "Suggesting a room from photos uses a paid service, and it isn't turned on."
    if settings.room_vision_provider == "fixture":
        return (
            "The test suggestion service can't be used on a public site."
            if serves_the_public(settings)
            else None
        )
    if not settings.room_vision_api_key.get_secret_value():
        return "The suggestion service has no API key set."
    if settings.room_vision_monthly_cap_cents <= 0:
        return "The suggestion service has no monthly spending cap set."
    return None


def build_provider(settings: Settings) -> RoomVisionProvider | None:
    if why_off(settings) is not None:
        return None
    if settings.room_vision_provider == "fixture":
        return FixtureProvider()
    return AnthropicRoomProvider(
        settings.room_vision_api_key.get_secret_value(),
        settings.room_vision_model,
        settings.room_vision_max_output_tokens,
        settings.room_vision_timeout_seconds,
        settings.room_vision_base_url or OFFICIAL_BASE_URL,
    )
