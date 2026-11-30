"""The Claude API through the official SDK.

The SDK would otherwise find credentials and a base URL in environment variables
or saved profiles, which could bill whatever account the machine happens to be
set up with. The key and the address are therefore always passed explicitly.

Request choices, per the current API documentation:
- tool choice is automatic: forcing a tool is rejected by several current models;
- `thinking` is not sent, so each model uses its own default;
- `temperature` is not sent;
- no automatic retries, so every attempt is accounted for in the cost ledger.
"""

from typing import Any

import anthropic
import httpx2

from roomfit.agent.provider import (
    ErrorKind,
    ModelReply,
    ProviderError,
    StopReason,
    ToolCall,
    Usage,
)

OFFICIAL_BASE_URL = "https://api.anthropic.com"
MAX_TEXT_CHARS = 4000


class AnthropicProvider:
    name = "anthropic"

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
        self._client = anthropic.Anthropic(
            api_key=api_key,
            base_url=base_url,
            max_retries=0,
            http_client=http_client,
        )

    def complete(
        self,
        system: str,
        tools: list[dict[str, Any]],
        messages: list[dict[str, Any]],
        timeout_seconds: float,
    ) -> ModelReply:
        request: dict[str, Any] = {
            "model": self.model,
            "max_tokens": self.max_output_tokens,
            "system": system,
            "tools": tools,
            "messages": messages,
            "tool_choice": {"type": "auto"},
            "output_config": {"effort": self.effort},
            "timeout": timeout_seconds,
        }
        try:
            response: Any = self._client.messages.create(**request)
        except Exception as error:
            raise _translate(error) from error
        try:
            return _reply(response)
        except Exception as error:
            raise ProviderError(
                ErrorKind.BAD_RESPONSE,
                f"unreadable response ({type(error).__name__})",
                may_have_been_billed=True,
            ) from error


def _reply(response: Any) -> ModelReply:
    content: list[dict[str, Any]] = []
    calls: list[ToolCall] = []
    text: list[str] = []
    for block in response.content:
        # Only the fields the API sent, so reasoning blocks go back unmodified.
        content.append(block.to_dict(mode="json"))
        if block.type == "tool_use":
            calls.append(ToolCall(id=str(block.id), name=str(block.name), input=block.input))
        elif block.type == "text":
            text.append(str(block.text))
    try:
        stop = StopReason(response.stop_reason)
    except ValueError:
        stop = StopReason.OTHER
    usage = response.usage
    return ModelReply(
        stop_reason=stop,
        content=content,
        tool_calls=calls,
        text="\n".join(text)[:MAX_TEXT_CHARS],
        usage=Usage(
            input_tokens=int(usage.input_tokens),
            output_tokens=int(usage.output_tokens),
            cache_read_tokens=int(usage.cache_read_input_tokens or 0),
            cache_write_tokens=int(usage.cache_creation_input_tokens or 0),
        ),
        request_id=getattr(response, "_request_id", None),
    )


def _translate(error: Exception) -> ProviderError:
    # Only the class name and status are kept: SDK messages can quote the request.
    def made(kind: ErrorKind, billed: bool) -> ProviderError:
        status = getattr(error, "status_code", None)
        detail = f"{type(error).__name__}" + (f" (HTTP {status})" if status else "")
        return ProviderError(kind, detail, may_have_been_billed=billed)

    if isinstance(error, anthropic.APITimeoutError):
        return made(ErrorKind.TIMEOUT, True)
    if isinstance(error, anthropic.APIConnectionError):
        return made(ErrorKind.CONNECTION, True)
    if isinstance(error, anthropic.RateLimitError):
        return made(ErrorKind.RATE_LIMITED, False)
    if isinstance(error, anthropic.APIStatusError):
        status = error.status_code
        if status == 529:
            return made(ErrorKind.OVERLOADED, False)
        if status in (401, 402, 403):
            return made(ErrorKind.AUTHENTICATION, False)
        if 400 <= status < 500:
            return made(ErrorKind.REJECTED, False)
        return made(ErrorKind.SERVER, True)
    return made(ErrorKind.BAD_RESPONSE, True)
