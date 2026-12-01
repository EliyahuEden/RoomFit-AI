"""OpenAI models through the Responses API, over plain HTTPS.

No SDK: the request is small, and plain HTTP means no credentials or base URL
are picked up from environment variables or saved profiles. The key and the
address are always passed explicitly.

Request choices, per developers.openai.com/api/docs (read 2026-12-01):
- `store: false`, so OpenAI is not asked to keep the room data for later
  retrieval; reasoning then travels back as `reasoning.encrypted_content`,
  which the docs say must be returned with tool results;
- tool choice is automatic;
- `temperature` is not sent;
- no automatic retries, so every attempt is accounted for in the cost ledger.

The agent loop keeps messages in one neutral shape (user text, the model's own
turn, tool results). This module translates them; the model's own turn is the
list of output items it returned, sent back unchanged.
"""

import json
from typing import Any

import httpx2

from roomfit.agent.provider import (
    ErrorKind,
    ModelReply,
    ProviderError,
    StopReason,
    ToolCall,
    Usage,
)

OFFICIAL_BASE_URL = "https://api.openai.com"
MAX_TEXT_CHARS = 4000
# Output items that can come back when only function tools are offered.
_KEPT_ITEMS = {"message", "function_call", "reasoning"}


class OpenAIProvider:
    name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str,
        effort: str,
        max_output_tokens: int,
        base_url: str = OFFICIAL_BASE_URL,
        http_client: httpx2.Client | None = None,
    ) -> None:
        self.model = model
        self.effort = effort
        self.max_output_tokens = max_output_tokens
        self._url = base_url.rstrip("/") + "/v1/responses"
        self._key = api_key
        self._client = http_client or httpx2.Client()

    def complete(
        self,
        system: str,
        tools: list[dict[str, Any]],
        messages: list[dict[str, Any]],
        timeout_seconds: float,
    ) -> ModelReply:
        request = {
            "model": self.model,
            "instructions": system,
            "input": to_input(messages),
            "tools": [to_function(tool) for tool in tools],
            "tool_choice": "auto",
            "reasoning": {"effort": self.effort},
            "max_output_tokens": self.max_output_tokens,
            "store": False,
            "include": ["reasoning.encrypted_content"],
        }
        try:
            response = self._client.post(
                self._url,
                json=request,
                headers={"authorization": f"Bearer {self._key}"},
                timeout=timeout_seconds,
            )
        except httpx2.TimeoutException as error:
            raise ProviderError(
                ErrorKind.TIMEOUT, type(error).__name__, may_have_been_billed=True
            ) from error
        except httpx2.HTTPError as error:
            raise ProviderError(
                ErrorKind.CONNECTION, type(error).__name__, may_have_been_billed=True
            ) from error
        if response.status_code != 200:
            raise _status_error(response)
        try:
            return _reply(response.json(), response.headers.get("x-request-id"))
        except ProviderError:
            raise
        except Exception as error:
            raise ProviderError(
                ErrorKind.BAD_RESPONSE,
                f"unreadable response ({type(error).__name__})",
                may_have_been_billed=True,
            ) from error


def to_function(tool: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "function",
        "name": tool["name"],
        "description": tool["description"],
        "parameters": tool["input_schema"],
        "strict": bool(tool.get("strict", False)),
    }


def to_input(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The loop's neutral messages as Responses API input items."""
    items: list[dict[str, Any]] = []
    for message in messages:
        content = message["content"]
        if message["role"] == "assistant":
            # This model's own output items, exactly as received.
            items.extend(content)
        elif isinstance(content, str):
            items.append({"role": "user", "content": content})
        else:
            for block in content:
                if block.get("type") != "tool_result":
                    raise ValueError(f"unexpected user block {block.get('type')!r}")
                items.append(
                    {
                        "type": "function_call_output",
                        "call_id": block["tool_use_id"],
                        "output": block["content"],
                    }
                )
    return items


def _reply(body: dict[str, Any], request_id: str | None) -> ModelReply:
    status = body["status"]
    if status == "failed":
        code = (body.get("error") or {}).get("code") or "unknown"
        raise ProviderError(
            ErrorKind.SERVER, f"response failed ({code})", may_have_been_billed=True
        )
    content: list[dict[str, Any]] = []
    calls: list[ToolCall] = []
    text: list[str] = []
    refused = False
    for item in body["output"]:
        if item["type"] not in _KEPT_ITEMS:
            continue
        content.append(item)
        if item["type"] == "function_call":
            try:
                arguments: object = json.loads(item["arguments"])
            except (TypeError, ValueError):
                # The tools reject it with a message the model can act on.
                arguments = item["arguments"]
            calls.append(ToolCall(id=str(item["call_id"]), name=str(item["name"]), input=arguments))
        elif item["type"] == "message":
            for part in item.get("content", []):
                if part.get("type") == "output_text":
                    text.append(str(part.get("text", "")))
                elif part.get("type") == "refusal":
                    refused = True
    reason = (body.get("incomplete_details") or {}).get("reason")
    if refused or reason == "content_filter":
        stop = StopReason.REFUSAL
    elif status == "incomplete" and reason == "max_output_tokens":
        stop = StopReason.MAX_TOKENS
    elif status == "incomplete":
        stop = StopReason.OTHER
    elif calls:
        stop = StopReason.TOOL_USE
    elif status == "completed":
        stop = StopReason.END_TURN
    else:
        stop = StopReason.OTHER
    usage = body["usage"]
    total_in = int(usage["input_tokens"])
    cached = int((usage.get("input_tokens_details") or {}).get("cached_tokens") or 0)
    return ModelReply(
        stop_reason=stop,
        content=content,
        tool_calls=calls,
        text="\n".join(text)[:MAX_TEXT_CHARS],
        usage=Usage(
            # OpenAI counts cached tokens inside input_tokens; the ledger keeps them apart.
            input_tokens=total_in - cached,
            # Reasoning tokens are part of output_tokens and billed as output.
            output_tokens=int(usage["output_tokens"]),
            cache_read_tokens=cached,
            cache_write_tokens=0,
        ),
        request_id=request_id,
    )


def _status_error(response: httpx2.Response) -> ProviderError:
    # Only the status and OpenAI's short error code are kept: messages can quote input.
    status = response.status_code
    try:
        code = str(response.json()["error"]["code"] or "")[:60]
    except Exception:
        code = ""
    detail = f"HTTP {status}" + (f" {code}" if code.replace("_", "").isalnum() else "")

    def made(kind: ErrorKind, billed: bool) -> ProviderError:
        return ProviderError(kind, detail, may_have_been_billed=billed)

    if status == 429:
        return made(ErrorKind.RATE_LIMITED, False)
    if status == 503:
        return made(ErrorKind.OVERLOADED, False)
    if status in (401, 402, 403):
        return made(ErrorKind.AUTHENTICATION, False)
    if 400 <= status < 500:
        return made(ErrorKind.REJECTED, False)
    return made(ErrorKind.SERVER, True)
