"""A local stand-in for the Claude Messages API. FOR TESTS ONLY.

It returns replies in the documented response shape so the REAL provider code
(SDK request building, parsing, error mapping) runs without a network or any
cost. It says nothing about how a real model behaves.
"""

import itertools
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx2

from roomfit.agent.anthropic_provider import AnthropicProvider

BASE_URL = "http://model-stub.test"
KEY = "stub-key-not-a-real-credential"
_ids = itertools.count(1)


def usage(input_tokens: int = 1000, output_tokens: int = 200) -> dict[str, int]:
    return {"input_tokens": input_tokens, "output_tokens": output_tokens}


def message(
    content: list[dict[str, Any]], stop_reason: str, tokens: dict[str, int] | None = None
) -> dict[str, Any]:
    return {
        "id": f"msg_{next(_ids)}",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5-5",
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": tokens or usage(),
    }


def tool_use(name: str, arguments: Any = None) -> dict[str, Any]:
    return {
        "type": "tool_use",
        "id": f"toolu_{next(_ids)}",
        "name": name,
        "input": {} if arguments is None else arguments,
    }


def calls(*blocks: dict[str, Any]) -> dict[str, Any]:
    return message(list(blocks), "tool_use")


def says(text: str, stop_reason: str = "end_turn") -> dict[str, Any]:
    return message([{"type": "text", "text": text}], stop_reason)


def submit(title: str, *reasons: tuple[str, str]) -> dict[str, Any]:
    return tool_use(
        "submit_proposal",
        {"title": title, "explanations": [{"item": i, "reason": r} for i, r in reasons]},
    )


# A scripted turn: a response body, an HTTP status, or code that runs when asked.
Turn = dict[str, Any] | int | Callable[[dict[str, Any]], Any]


@dataclass
class StubAPI:
    turns: list[Turn] = field(default_factory=list)
    requests: list[dict[str, Any]] = field(default_factory=list)
    headers: list[dict[str, str]] = field(default_factory=list)

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == "/v1/messages", request.url.path
        body = json.loads(request.content)
        self.requests.append(body)
        self.headers.append(dict(request.headers))
        assert self.turns, "the model was called more often than the script expected"
        turn = self.turns.pop(0)
        if callable(turn):
            turn = turn(body)
        if isinstance(turn, httpx2.Response):
            return turn
        if isinstance(turn, int):
            return httpx2.Response(
                turn,
                json={"type": "error", "error": {"type": "api_error", "message": "stub error"}},
            )
        return httpx2.Response(200, json=turn)

    def provider(self, **options: Any) -> AnthropicProvider:
        return AnthropicProvider(
            api_key=KEY,
            model=options.pop("model", "claude-opus-5-5"),
            effort="medium",
            max_output_tokens=options.pop("max_output_tokens", 2000),
            base_url=BASE_URL,
            http_client=httpx2.Client(transport=httpx2.MockTransport(self.handle)),
            **options,
        )
