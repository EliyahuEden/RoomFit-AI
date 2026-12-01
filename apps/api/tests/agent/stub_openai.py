"""A local stand-in for the OpenAI Responses API. FOR TESTS ONLY.

Replies follow the documented response shape, so the REAL OpenAI provider code
(request building, translation, parsing, error mapping) runs without a network
or any cost. It says nothing about how a real model behaves.
"""

import itertools
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx2

from roomfit.agent.openai_provider import OpenAIProvider

BASE_URL = "http://openai-stub.test"
KEY = "stub-openai-key-not-a-real-credential"
_ids = itertools.count(1)


def usage(input_tokens: int = 1000, output_tokens: int = 200, cached: int = 0) -> dict[str, Any]:
    return {
        "input_tokens": input_tokens,
        "input_tokens_details": {"cached_tokens": cached},
        "output_tokens": output_tokens,
        "output_tokens_details": {"reasoning_tokens": 50},
        "total_tokens": input_tokens + output_tokens,
    }


def reasoning() -> dict[str, Any]:
    return {
        "type": "reasoning",
        "id": f"rs_{next(_ids)}",
        "summary": [],
        "encrypted_content": f"opaque-{next(_ids)}",
    }


def function_call(name: str, arguments: Any = None) -> dict[str, Any]:
    return {
        "type": "function_call",
        "id": f"fc_{next(_ids)}",
        "call_id": f"call_{next(_ids)}",
        "name": name,
        "arguments": json.dumps({} if arguments is None else arguments),
        "status": "completed",
    }


def text(words: str, kind: str = "output_text") -> dict[str, Any]:
    part = (
        {"type": kind, "text": words} if kind == "output_text" else {"type": kind, "refusal": words}
    )
    return {
        "type": "message",
        "id": f"msg_{next(_ids)}",
        "role": "assistant",
        "status": "completed",
        "content": [part],
    }


def response(
    output: list[dict[str, Any]],
    status: str = "completed",
    incomplete: str | None = None,
    tokens: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "id": f"resp_{next(_ids)}",
        "object": "response",
        "status": status,
        "incomplete_details": {"reason": incomplete} if incomplete else None,
        "error": None,
        "model": "gpt-6-luna",
        "output": output,
        "usage": tokens or usage(),
    }


def calls(*items: dict[str, Any]) -> dict[str, Any]:
    return response([reasoning(), *items])


def submit(title: str, *reasons: tuple[str, str]) -> dict[str, Any]:
    return function_call(
        "submit_proposal",
        {"title": title, "explanations": [{"item": i, "reason": r} for i, r in reasons]},
    )


Turn = dict[str, Any] | int | Callable[[dict[str, Any]], Any]


@dataclass
class StubOpenAI:
    turns: list[Turn] = field(default_factory=list)
    requests: list[dict[str, Any]] = field(default_factory=list)
    headers: list[dict[str, str]] = field(default_factory=list)

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        assert str(request.url) == f"{BASE_URL}/v1/responses", str(request.url)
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
                json={
                    "error": {
                        "message": "stub error quoting the input",
                        "type": "x",
                        "code": "stub_code",
                    }
                },
            )
        return httpx2.Response(200, json=turn, headers={"x-request-id": "req_stub"})

    def provider(self, **options: Any) -> OpenAIProvider:
        return OpenAIProvider(
            api_key=KEY,
            model=options.pop("model", "gpt-6-luna"),
            effort="medium",
            max_output_tokens=options.pop("max_output_tokens", 2000),
            base_url=BASE_URL,
            http_client=httpx2.Client(transport=httpx2.MockTransport(self.handle)),
            **options,
        )
