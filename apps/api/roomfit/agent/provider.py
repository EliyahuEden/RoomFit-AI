"""What the agent needs from a model, independent of any vendor.

`content` is the vendor's own representation of the assistant turn. The loop
never inspects or edits it; it only sends it back unchanged, which some models
require for their reasoning blocks.
"""

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Protocol


class StopReason(StrEnum):
    END_TURN = "end_turn"
    TOOL_USE = "tool_use"
    MAX_TOKENS = "max_tokens"
    REFUSAL = "refusal"
    CONTEXT_WINDOW = "model_context_window_exceeded"
    OTHER = "other"


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    input: object


@dataclass(frozen=True)
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


@dataclass(frozen=True)
class ModelReply:
    stop_reason: StopReason
    content: list[dict[str, Any]]
    tool_calls: list[ToolCall] = field(default_factory=list)
    text: str = ""
    usage: Usage = Usage()
    request_id: str | None = None


class ErrorKind(StrEnum):
    TIMEOUT = "timeout"
    CONNECTION = "connection"
    RATE_LIMITED = "rate_limited"
    OVERLOADED = "overloaded"
    AUTHENTICATION = "authentication"
    REJECTED = "rejected_request"
    SERVER = "server_error"
    BAD_RESPONSE = "bad_response"


class ProviderError(Exception):
    """A failed model call. The message must never contain a key or request body."""

    def __init__(self, kind: ErrorKind, detail: str, *, may_have_been_billed: bool) -> None:
        super().__init__(f"{kind.value}: {detail}")
        self.kind = kind
        # When unsure, True: the cost reservation then stays counted as spent.
        self.may_have_been_billed = may_have_been_billed


class ModelProvider(Protocol):
    name: str
    model: str
    max_output_tokens: int

    def complete(
        self,
        system: str,
        tools: list[dict[str, Any]],
        messages: list[dict[str, Any]],
        timeout_seconds: float,
    ) -> ModelReply: ...
