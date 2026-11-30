"""The real provider code against the stub API, the on/off rules, and prices."""

from decimal import Decimal

import httpx2
import pytest
from hypothesis import given
from hypothesis import strategies as st

from roomfit.agent.factory import build_provider, why_disabled
from roomfit.agent.pricing import PRICES, cost_microusd, worst_case_microusd
from roomfit.agent.provider import ErrorKind, ProviderError, StopReason, Usage
from roomfit.agent.tools import TOOL_DEFINITIONS
from roomfit.config import Settings
from tests.agent.stub_api import KEY, StubAPI, calls, message, says, tool_use

HELLO = [{"role": "user", "content": "hello"}]


def complete(stub: StubAPI, messages: list | None = None, **options: object):
    return stub.provider(**options).complete("system", TOOL_DEFINITIONS, messages or HELLO, 30)


def test_the_request_follows_the_documented_rules() -> None:
    stub = StubAPI([says("ok")])

    complete(stub)

    [sent] = stub.requests
    assert sent["model"] == "claude-opus-5-5"
    assert sent["max_tokens"] == 2000
    assert sent["tool_choice"] == {"type": "auto"}
    assert sent["output_config"] == {"effort": "medium"}
    assert [t["name"] for t in sent["tools"]] == [t["name"] for t in TOOL_DEFINITIONS]
    assert all(t["strict"] is True for t in sent["tools"])
    # Rejected or undocumented on current models.
    assert not {"thinking", "temperature", "top_p", "top_k"} & sent.keys()


def test_machine_credentials_and_addresses_are_never_used(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "ambient-key-must-not-be-sent")
    monkeypatch.setenv("ANTHROPIC_AUTH_TOKEN", "ambient-token-must-not-be-sent")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://ambient.invalid")
    stub = StubAPI([says("ok")])

    complete(stub)  # the stub asserts it was reached at its own address

    [headers] = stub.headers
    # SDK 2.14 sends an API key as a bearer token. Ours, and nothing else's.
    assert headers["authorization"] == f"Bearer {KEY}"
    assert "x-api-key" not in headers
    assert "ambient" not in str(headers)


def test_a_reply_with_tools_and_usage_is_parsed() -> None:
    reply_body = message(
        [{"type": "text", "text": "Looking."}, tool_use("move_furniture", {"item": "f1"})],
        "tool_use",
        {
            "input_tokens": 10,
            "output_tokens": 20,
            "cache_read_input_tokens": 5,
            "cache_creation_input_tokens": 7,
        },
    )

    reply = complete(StubAPI([reply_body]))

    assert reply.stop_reason is StopReason.TOOL_USE
    assert [(c.name, c.input) for c in reply.tool_calls] == [("move_furniture", {"item": "f1"})]
    assert reply.text == "Looking."
    assert reply.usage == Usage(10, 20, 5, 7)


def test_reasoning_blocks_are_sent_back_exactly_as_received() -> None:
    thinking = {"type": "thinking", "thinking": "", "signature": "opaque-signature=="}
    stub = StubAPI([message([thinking, tool_use("check_fit")], "tool_use"), says("done")])
    provider = stub.provider()
    first = provider.complete("system", TOOL_DEFINITIONS, HELLO, 30)

    provider.complete(
        "system",
        TOOL_DEFINITIONS,
        [*HELLO, {"role": "assistant", "content": first.content}, {"role": "user", "content": "r"}],
        30,
    )

    assert stub.requests[1]["messages"][1]["content"][0] == thinking


@pytest.mark.parametrize(
    ("stop", "expected"),
    [
        ("end_turn", StopReason.END_TURN),
        ("max_tokens", StopReason.MAX_TOKENS),
        ("refusal", StopReason.REFUSAL),
        ("model_context_window_exceeded", StopReason.CONTEXT_WINDOW),
        ("pause_turn", StopReason.OTHER),
    ],
)
def test_stop_reasons(stop: str, expected: StopReason) -> None:
    assert complete(StubAPI([says("x", stop)])).stop_reason is expected


def _raise(error: type[Exception]):
    def turn(_: dict) -> None:
        raise error("boom with a secret request body")

    return turn


@pytest.mark.parametrize(
    ("turn", "kind", "billed"),
    [
        (429, ErrorKind.RATE_LIMITED, False),
        (529, ErrorKind.OVERLOADED, False),
        (401, ErrorKind.AUTHENTICATION, False),
        (402, ErrorKind.AUTHENTICATION, False),
        (403, ErrorKind.AUTHENTICATION, False),
        (400, ErrorKind.REJECTED, False),
        (404, ErrorKind.REJECTED, False),
        (500, ErrorKind.SERVER, True),
        (503, ErrorKind.SERVER, True),
        (_raise(httpx2.ReadTimeout), ErrorKind.TIMEOUT, True),
        (_raise(httpx2.ConnectError), ErrorKind.CONNECTION, True),
        (lambda _: httpx2.Response(200, text="<html>not json"), ErrorKind.BAD_RESPONSE, True),
        (lambda _: httpx2.Response(200, json={"type": "message"}), ErrorKind.BAD_RESPONSE, True),
    ],
    ids=[
        "429",
        "529",
        "401",
        "402",
        "403",
        "400",
        "404",
        "500",
        "503",
        "timeout",
        "connect",
        "not-json",
        "missing-fields",
    ],
)
def test_failures_become_safe_errors_without_retries(
    turn: object, kind: ErrorKind, billed: bool
) -> None:
    stub = StubAPI([turn])  # type: ignore[list-item]

    with pytest.raises(ProviderError) as caught:
        complete(stub)

    assert (caught.value.kind, caught.value.may_have_been_billed) == (kind, billed)
    assert len(stub.requests) == 1, "automatic retries would hide spending"
    assert KEY not in str(caught.value) and "secret request body" not in str(caught.value)


# ---------------------------------------------------------------- on and off

ENABLED = {
    "llm_provider": "anthropic",
    "llm_api_key": "a-configured-key",
    "llm_monthly_cost_cap_usd": Decimal("5"),
}


@pytest.fixture(autouse=True)
def _no_custom_headers(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANTHROPIC_CUSTOM_HEADERS", raising=False)


def test_the_assistant_is_off_by_default_even_with_machine_credentials(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "ambient")

    assert build_provider(Settings()) is None


def test_provider_key_and_cap_together_enable_it() -> None:
    provider = build_provider(Settings(**ENABLED))  # type: ignore[arg-type]

    assert provider is not None and provider.model == "claude-opus-5-5"


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"llm_provider": "disabled"}, "PROVIDER"),
        ({"llm_api_key": ""}, "API_KEY"),
        ({"llm_monthly_cost_cap_usd": Decimal("0")}, "COST_CAP"),
        ({"llm_user_daily_cost_cap_usd": Decimal("0")}, "daily"),
        ({"llm_user_daily_runs": 0}, "daily"),
        ({"llm_model": "claude-unpriced-model"}, "No price"),
        ({"llm_base_url": "http://elsewhere.example", "env": "development"}, "test environment"),
    ],
)
def test_anything_missing_keeps_it_off(change: dict, reason: str) -> None:
    settings = Settings(**{**ENABLED, **change})

    assert build_provider(settings) is None
    assert reason in (why_disabled(settings) or "")


def test_ambient_custom_headers_keep_it_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_CUSTOM_HEADERS", "x-extra: 1")

    assert build_provider(Settings(**ENABLED)) is None  # type: ignore[arg-type]


# ---------------------------------------------------------------- prices


def test_costs_are_exact_micro_dollars() -> None:
    assert cost_microusd("claude-opus-5-5", Usage(1_000_000, 0)) == 4_000_000
    assert cost_microusd("claude-sonnet-5-5", Usage(10_000, 2_000)) == 40_000
    assert cost_microusd("claude-opus-5-5", Usage(0, 0, 1_000, 1_000)) == 200 + 5_000


def test_haiku_charges_more_for_long_prompts() -> None:
    assert cost_microusd("claude-haiku-5-5", Usage(100_000, 0)) == 10_000
    assert cost_microusd("claude-haiku-5-5", Usage(100_001, 0)) == 50_001


tokens = st.integers(0, 60_000)


@given(st.sampled_from(sorted(PRICES)), tokens, tokens, tokens, st.integers(0, 8_000))
def test_the_reservation_is_never_below_the_real_cost(
    model: str, plain: int, written: int, read: int, output: int
) -> None:
    used = Usage(plain, output, read, written)

    assert worst_case_microusd(model, plain + written + read, 8_000) >= cost_microusd(model, used)


def test_calls_helper_builds_tool_use_turns() -> None:
    assert complete(StubAPI([calls(tool_use("check_fit"))])).stop_reason is StopReason.TOOL_USE
