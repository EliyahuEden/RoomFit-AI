"""The OpenAI provider against a local stub: requests, translation, parsing, errors."""

from decimal import Decimal

import httpx2
import pytest

from roomfit.agent.factory import build_provider, why_disabled
from roomfit.agent.loop import Limits, RunStatus, run_agent
from roomfit.agent.openai_provider import OpenAIProvider
from roomfit.agent.pricing import cost_microusd
from roomfit.agent.provider import ErrorKind, ProviderError, StopReason, Usage
from roomfit.agent.tools import TOOL_DEFINITIONS
from roomfit.config import Settings
from tests.agent.stub_openai import (
    KEY,
    StubOpenAI,
    calls,
    function_call,
    reasoning,
    response,
    submit,
    text,
    usage,
)
from tests.agent.test_loop import Recorder
from tests.agent.test_tools import session

HELLO = [{"role": "user", "content": "hello"}]


def complete(stub: StubOpenAI, messages: list | None = None):
    return stub.provider().complete("system rules", TOOL_DEFINITIONS, messages or HELLO, 30)


def test_the_request_follows_the_documented_shape() -> None:
    stub = StubOpenAI([response([text("ok")])])

    complete(stub)

    [sent] = stub.requests
    assert sent["model"] == "gpt-6-luna"
    assert sent["instructions"] == "system rules"
    assert sent["input"] == [{"role": "user", "content": "hello"}]
    assert sent["max_output_tokens"] == 2000
    assert sent["reasoning"] == {"effort": "medium"}
    assert sent["tool_choice"] == "auto"
    # Not kept by OpenAI for later retrieval; reasoning comes back encrypted instead.
    assert sent["store"] is False
    assert sent["include"] == ["reasoning.encrypted_content"]
    assert [t["name"] for t in sent["tools"]] == [t["name"] for t in TOOL_DEFINITIONS]
    for tool, original in zip(sent["tools"], TOOL_DEFINITIONS, strict=True):
        assert tool == {
            "type": "function",
            "name": original["name"],
            "description": original["description"],
            "parameters": original["input_schema"],
            "strict": True,
        }
    assert not {"temperature", "top_p"} & sent.keys()


def test_machine_credentials_and_addresses_are_never_used(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "ambient-key-must-not-be-sent")
    monkeypatch.setenv("OPENAI_BASE_URL", "http://ambient.invalid")
    stub = StubOpenAI([response([text("ok")])])

    complete(stub)  # the stub asserts it was reached at its own address

    [headers] = stub.headers
    assert headers["authorization"] == f"Bearer {KEY}"
    assert "ambient" not in str(headers)


def test_tool_calls_usage_and_request_id_are_parsed() -> None:
    call = function_call("move_furniture", {"item": "f1", "x_mm": 900, "y_mm": 400})
    stub = StubOpenAI(
        [response([reasoning(), text("Moving it."), call], tokens=usage(1200, 300, cached=200))]
    )

    reply = complete(stub)

    assert reply.stop_reason is StopReason.TOOL_USE
    [parsed] = reply.tool_calls
    assert (parsed.id, parsed.name) == (call["call_id"], "move_furniture")
    assert parsed.input == {"item": "f1", "x_mm": 900, "y_mm": 400}
    assert reply.text == "Moving it."
    # Cached tokens are inside OpenAI's input count; the ledger keeps them apart.
    assert reply.usage == Usage(input_tokens=1000, output_tokens=300, cache_read_tokens=200)
    assert reply.request_id == "req_stub"


def test_the_models_turn_and_tool_results_go_back_in_its_own_format() -> None:
    first = calls(function_call("get_room_scene"))
    stub = StubOpenAI([first, response([text("done")])])
    provider = stub.provider()
    reply = provider.complete("s", TOOL_DEFINITIONS, HELLO, 30)

    history = [
        *HELLO,
        {"role": "assistant", "content": reply.content},
        {
            "role": "user",
            "content": [
                {
                    "type": "tool_result",
                    "tool_use_id": reply.tool_calls[0].id,
                    "content": '{"ok":1}',
                }
            ],
        },
    ]
    provider.complete("s", TOOL_DEFINITIONS, history, 30)

    sent = stub.requests[1]["input"]
    # Reasoning (with its encrypted content) and the call, exactly as received.
    assert sent[1:3] == first["output"]
    assert sent[3] == {
        "type": "function_call_output",
        "call_id": reply.tool_calls[0].id,
        "output": '{"ok":1}',
    }


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        (response([text("all set")]), StopReason.END_TURN),
        (response([text("no", "refusal")]), StopReason.REFUSAL),
        (response([text("cut")], "incomplete", "max_output_tokens"), StopReason.MAX_TOKENS),
        (response([], "incomplete", "content_filter"), StopReason.REFUSAL),
        (response([], "incomplete", "max_messages"), StopReason.OTHER),
        (response([], "queued"), StopReason.OTHER),
    ],
    ids=["completed", "refusal", "max-tokens", "content-filter", "other-incomplete", "queued"],
)
def test_stop_reasons(body: dict, expected: StopReason) -> None:
    assert complete(StubOpenAI([body])).stop_reason is expected


def test_unparseable_arguments_reach_the_tools_as_text() -> None:
    bad = function_call("move_furniture")
    bad["arguments"] = "{not json"

    [call] = complete(StubOpenAI([response([bad])])).tool_calls

    assert call.input == "{not json"


def _raise(error: type[Exception]):
    def turn(_: dict) -> None:
        raise error("boom with a secret request body")

    return turn


@pytest.mark.parametrize(
    ("turn", "kind", "billed"),
    [
        (429, ErrorKind.RATE_LIMITED, False),
        (503, ErrorKind.OVERLOADED, False),
        (401, ErrorKind.AUTHENTICATION, False),
        (403, ErrorKind.AUTHENTICATION, False),
        (400, ErrorKind.REJECTED, False),
        (404, ErrorKind.REJECTED, False),
        (500, ErrorKind.SERVER, True),
        (_raise(httpx2.ReadTimeout), ErrorKind.TIMEOUT, True),
        (_raise(httpx2.ConnectError), ErrorKind.CONNECTION, True),
        (lambda _: httpx2.Response(200, text="<html>not json"), ErrorKind.BAD_RESPONSE, True),
        (
            lambda _: httpx2.Response(200, json={"status": "completed"}),
            ErrorKind.BAD_RESPONSE,
            True,
        ),
        (
            lambda _: httpx2.Response(
                200, json={**response([]), "status": "failed", "error": {"code": "server_error"}}
            ),
            ErrorKind.SERVER,
            True,
        ),
    ],
    ids=[
        "429",
        "503",
        "401",
        "403",
        "400",
        "404",
        "500",
        "timeout",
        "connect",
        "not-json",
        "missing-fields",
        "failed",
    ],
)
def test_failures_become_safe_errors_without_retries(
    turn: object, kind: ErrorKind, billed: bool
) -> None:
    stub = StubOpenAI([turn])  # type: ignore[list-item]

    with pytest.raises(ProviderError) as caught:
        complete(stub)

    assert (caught.value.kind, caught.value.may_have_been_billed) == (kind, billed)
    assert len(stub.requests) == 1, "automatic retries would hide spending"
    message = str(caught.value)
    assert KEY not in message and "secret request body" not in message
    assert "quoting the input" not in message


def test_a_whole_run_works_through_the_openai_provider() -> None:
    stub = StubOpenAI(
        [
            calls(function_call("get_room_scene")),
            calls(function_call("move_furniture", {"item": "f2", "x_mm": 3000, "y_mm": 400})),
            calls(submit("Move desk", ("f2", "Closer to the window"))),
        ]
    )
    recorder = Recorder()

    result = run_agent(stub.provider(), session(), "Move the desk", Limits(), recorder)  # type: ignore[arg-type]

    assert result.status is RunStatus.PROPOSED
    assert result.submission is not None and result.submission.title == "Move desk"
    assert result.model_calls == 3
    # The last request carries every earlier turn and tool result.
    kinds = [item.get("type", "user") for item in stub.requests[2]["input"]]
    assert kinds.count("function_call_output") == 2
    assert kinds.count("reasoning") == 2


# ---------------------------------------------------------------- on and off, and price

ENABLED = {
    "llm_provider": "openai",
    "llm_api_key": "a-configured-key",
    "llm_model": "gpt-6-luna",
    "llm_monthly_cost_cap_usd": Decimal("3"),
}


def test_openai_with_a_priced_openai_model_enables_it() -> None:
    provider = build_provider(Settings(**ENABLED))  # type: ignore[arg-type]

    assert isinstance(provider, OpenAIProvider) and provider.model == "gpt-6-luna"


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"llm_model": "claude-opus-5-5"}, "not served by provider"),
        ({"llm_model": "gpt-unpriced"}, "No price"),
        ({"llm_provider": "anthropic"}, "not served by provider"),
        ({"llm_api_key": ""}, "API_KEY"),
    ],
)
def test_mismatched_or_missing_settings_keep_it_off(change: dict, reason: str) -> None:
    settings = Settings(**{**ENABLED, **change})

    assert build_provider(settings) is None
    assert reason in (why_disabled(settings) or "")


def test_ambient_anthropic_headers_do_not_matter_for_openai(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ANTHROPIC_CUSTOM_HEADERS", "x-extra: 1")

    assert build_provider(Settings(**ENABLED)) is not None  # type: ignore[arg-type]


def test_luna_costs_follow_the_official_table() -> None:
    # $0.10 in, $0.50 out, $0.01 cached, per million tokens.
    assert cost_microusd("gpt-6-luna", Usage(200_000, 0)) == 20_000
    assert cost_microusd("gpt-6-luna", Usage(0, 100_000)) == 50_000
    assert cost_microusd("gpt-6-luna", Usage(0, 0, 200_000, 0)) == 2_000
    # Over 272K prompt tokens: 2x input, 1.5x output, for the whole request.
    assert cost_microusd("gpt-6-luna", Usage(272_001, 1_000)) == 54_401 + 750


def test_encrypted_reasoning_does_not_count_as_huge_input() -> None:
    """A run stopped on its own size estimate while OpenAI reported ~5K input tokens."""
    blob = "x" * 30_000  # opaque ciphertext: many bytes, few tokens

    def turn(output: list[dict]) -> dict:
        thinking = {**reasoning(), "encrypted_content": blob}
        return response([thinking, *output], tokens=usage(2000, 300))

    stub = StubOpenAI(
        [
            turn([function_call("get_room_scene")]),
            turn([function_call("move_furniture", {"item": "f2", "x_mm": 3000, "y_mm": 400})]),
            turn([function_call("check_fit")]),
            turn([submit("Move desk", ("f2", "r"))]),
        ]
    )
    recorder = Recorder()

    result = run_agent(stub.provider(), session(), "Move the desk", Limits(), recorder)  # type: ignore[arg-type]

    assert result.status is RunStatus.PROPOSED
    # Each earlier turn counts at most 300 * 1.25 + 200 tokens, not 30 KB.
    assert max(recorder.reservations) < 60_000
