"""Model prices, used for cost caps.

Sources: platform.claude.com/docs/en/about-claude/pricing, read 2026-11-30;
developers.openai.com/api/docs/pricing and the gpt-6-luna model page, read
2026-12-01 (OpenAI lists no cache-write price, so writes count as input).
Prices change; check them before raising a cap. A model that is not listed here
cannot be enabled, because a cap without a price protects nothing.

A price of N US dollars per million tokens is exactly N micro-dollars per token,
so all arithmetic stays in micro-dollars.
"""

import math
from dataclasses import dataclass

from roomfit.agent.provider import Usage

PRICES_CHECKED_ON = "2026-12-01"


@dataclass(frozen=True)
class Price:
    input: float
    output: float
    cache_write: float  # the 5 minute rate
    cache_read: float


PRICES: dict[str, Price] = {
    "claude-opus-5-5": Price(4, 20, 5, 0.20),
    "claude-sonnet-5-5": Price(2, 10, 2.50, 0.10),
    "claude-haiku-5-5": Price(0.10, 0.50, 0.125, 0.01),
    "claude-fable-5-2": Price(8, 40, 10, 0.20),
    "gpt-6-luna": Price(0.10, 0.50, 0.10, 0.01),
}
# Which provider serves each model. A model is only used with its own provider.
PROVIDER_OF: dict[str, str] = {
    model: ("openai" if model.startswith("gpt-") else "anthropic") for model in PRICES
}
# Haiku 5.5 charges more once a prompt passes this size.
HAIKU_LONG_PROMPT_TOKENS = 100_000
HAIKU_LONG = Price(0.50, 2.50, 0.625, 0.05)
# GPT-6 Luna: above this, 2x input and cache rates and 1.5x output, for the whole request.
LUNA_LONG_PROMPT_TOKENS = 272_000
LUNA_LONG = Price(0.20, 0.75, 0.20, 0.02)


def price_for(model: str, prompt_tokens: int) -> Price:
    if model == "claude-haiku-5-5" and prompt_tokens > HAIKU_LONG_PROMPT_TOKENS:
        return HAIKU_LONG
    if model == "gpt-6-luna" and prompt_tokens > LUNA_LONG_PROMPT_TOKENS:
        return LUNA_LONG
    return PRICES[model]


def cost_microusd(model: str, usage: Usage) -> int:
    prompt = usage.input_tokens + usage.cache_read_tokens + usage.cache_write_tokens
    price = price_for(model, prompt)
    return math.ceil(
        usage.input_tokens * price.input
        + usage.output_tokens * price.output
        + usage.cache_write_tokens * price.cache_write
        + usage.cache_read_tokens * price.cache_read
    )


def worst_case_microusd(model: str, input_token_bound: int, max_output_tokens: int) -> int:
    """The most one call can cost: all input uncached or written to cache, all output used."""
    price = price_for(model, input_token_bound)
    return math.ceil(
        input_token_bound * max(price.input, price.cache_write) + max_output_tokens * price.output
    )
