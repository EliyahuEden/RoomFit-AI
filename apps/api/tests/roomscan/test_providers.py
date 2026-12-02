"""Stage B adapter against recorded replies, the test service, and the off switch.

No real service is called: the Claude API is the local stub from the
assistant's tests, in the documented response shape.
"""

import base64
import io
import json
from typing import Any

import httpx2
import pytest
from PIL import Image

from roomfit.config import Settings
from roomfit.roomscan.providers import (
    AnthropicRoomProvider,
    FixtureProvider,
    RoomGuess,
    SuggestionFailed,
    build_provider,
    why_off,
)
from roomfit.roomscan.service import draft_room
from tests.agent.stub_api import BASE_URL, KEY, StubAPI, message

GUESS = {
    "corners_mm": [[0, 0], [3800, 0], [3800, 3200], [0, 3200]],
    "ceiling_height_mm": 2500,
    "openings": [
        {
            "kind": "door",
            "wall_index": 2,
            "offset_mm": 400,
            "width_mm": 800,
            "height_mm": 2000,
            "sill_height_mm": 0,
        },
    ],
    "wall_color": "#E9E2D6",
    "floor_color": "#a17c57",
    "notes": ["Sizes guessed from the door."],
}


def photo(size: tuple[int, int] = (2560, 1920)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, (200, 190, 180)).save(out, "JPEG")
    return out.getvalue()


def adapter(stub: StubAPI, **options: Any) -> AnthropicRoomProvider:
    return AnthropicRoomProvider(
        api_key=KEY,
        model="claude-opus-5-5",
        max_output_tokens=options.pop("max_output_tokens", 4000),
        timeout_seconds=30,
        base_url=BASE_URL,
        http_client=httpx2.Client(transport=httpx2.MockTransport(stub.handle)),
    )


def answer(data: Any, stop: str = "end_turn") -> dict[str, Any]:
    return message(
        [{"type": "text", "text": json.dumps(data)}],
        stop,
        {"input_tokens": 5000, "output_tokens": 800},
    )


def test_the_request_sends_smaller_photos_and_asks_for_plain_data() -> None:
    stub = StubAPI([answer(GUESS)])
    result = adapter(stub).suggest([photo(), photo((800, 600))])

    [sent] = stub.requests
    assert sent["model"] == "claude-opus-5-5" and sent["max_tokens"] == 4000
    assert sent["output_config"]["format"]["type"] == "json_schema"
    assert not {"thinking", "temperature", "top_p", "top_k", "tools"} & sent.keys()
    images = [b for b in sent["messages"][0]["content"] if b["type"] == "image"]
    assert len(images) == 2
    big = Image.open(io.BytesIO(base64.b64decode(images[0]["source"]["data"])))
    assert big.width * big.height <= 1_150_000
    # The photo is sent in the body: no link to it is needed.
    assert images[0]["source"]["type"] == "base64"
    assert result.guess.corners_mm[1] == (3800, 0)
    # 5000 input tokens at $4/M and 800 output at $20/M.
    assert result.cost_microusd == 5000 * 4 + 800 * 20


def test_the_worst_case_covers_six_photos_at_full_output() -> None:
    worst = adapter(StubAPI()).worst_case_microusd(6)
    assert 100_000 < worst < 200_000  # between 10 and 20 cents


@pytest.mark.parametrize(
    ("turn", "message_part", "billed"),
    [
        (401, "API key", "none"),
        (429, "busy", "none"),
        (500, "problem", "worst"),
        (lambda _: (_ for _ in ()).throw(httpx2.ReadTimeout("slow")), "too long", "worst"),
        (lambda _: (_ for _ in ()).throw(httpx2.ConnectError("down")), "reached", "worst"),
        (answer(GUESS, "refusal"), "declined", "real"),
        (answer(GUESS, "max_tokens"), "cut short", "real"),
        (answer({"corners_mm": "nonsense"}), "can't read", "real"),
    ],
    ids=["401", "429", "500", "timeout", "connect", "refusal", "cut-short", "bad-shape"],
)
def test_failures_say_why_and_count_what_may_have_been_billed(
    turn: Any, message_part: str, billed: str
) -> None:
    stub = StubAPI([turn])
    provider = adapter(stub)
    with pytest.raises(SuggestionFailed, match=message_part) as caught:
        provider.suggest([photo()])
    expected = {"none": 0, "worst": provider.worst_case_microusd(1), "real": 5000 * 4 + 800 * 20}
    assert caught.value.billed_microusd == expected[billed]
    assert len(stub.requests) == 1, "automatic retries would hide spending"
    assert KEY not in str(caught.value)


def test_a_guess_becomes_an_estimated_room_and_lists_what_it_left_out() -> None:
    room, notes, left_out = draft_room(FixtureProvider().suggest([]).guess)
    assert room.geometry_status == "estimated" and room.size_estimated
    assert not room.features_confirmed
    assert [o.name for o in room.openings] == ["Door 1", "Window 1"]
    assert [x.name for x in left_out] == ["Window 2"] and "3500 mm wall" in left_out[0].reason
    assert room.look and room.look.walls and room.look.walls.color == "#e9e2d6"
    assert "test service" in notes[0]


def test_an_outline_away_from_the_origin_is_moved_and_colours_are_normalised() -> None:
    guess = RoomGuess.model_validate(
        {**GUESS, "corners_mm": [[500, 500], [4300, 500], [4300, 3700], [500, 3700]]}
    )
    room, _, left_out = draft_room(guess)
    assert (room.vertices[0].x_mm, room.vertices[0].y_mm) == (0, 0)
    assert room.look and room.look.walls and room.look.walls.color == "#e9e2d6"
    assert left_out == []


def test_an_unusable_outline_is_refused() -> None:
    guess = RoomGuess.model_validate({**GUESS, "corners_mm": [[0, 0], [50, 0], [50, 50]]})
    with pytest.raises(SuggestionFailed, match="outline can't be used"):
        draft_room(guess)


def test_an_impossible_ceiling_is_clamped_and_said() -> None:
    room, notes, _ = draft_room(RoomGuess.model_validate({**GUESS, "ceiling_height_mm": 900}))
    assert room.ceiling_height_mm == 1500 and "ceiling height was changed" in notes[-1]


def test_suggestions_are_off_by_default_and_need_a_key_and_a_cap() -> None:
    assert (
        why_off(Settings(env="test")) is not None and build_provider(Settings(env="test")) is None
    )
    assert "API key" in (why_off(Settings(env="test", room_vision_provider="anthropic")) or "")
    capless = Settings(env="test", room_vision_provider="anthropic", room_vision_api_key="k")
    assert "spending cap" in (why_off(capless) or "")
    ready = Settings(
        env="test",
        room_vision_provider="anthropic",
        room_vision_api_key="k",
        room_vision_monthly_cap_cents=200,
    )
    assert why_off(ready) is None and isinstance(build_provider(ready), AnthropicRoomProvider)


def test_the_test_service_is_refused_on_a_public_site() -> None:
    public = Settings(
        env="production", room_vision_provider="fixture", public_url="https://roomfit.example"
    )
    assert "public site" in (why_off(public) or "")
