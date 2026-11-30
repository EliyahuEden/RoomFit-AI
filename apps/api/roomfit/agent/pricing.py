"""Model prices, used for cost caps.

Source: platform.claude.com/docs/en/about-claude/pricing, read 2026-11-30.
Prices change; check them before raising a cap. A model that is not listed here
cannot be enabled, because a cap without a price protects nothing.

A price of N US dollars per million tokens is exactly N micro-dollars per token,
so all arithmetic stays in micro-dollars.
"""

import math
from dataclasses import dataclass

from roomfit.agent.provider import Usage

PRICES_CHECKED_ON = "2026-11-30"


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
}
# Haiku 5.5 charges more once a prompt passes this size.
HAIKU_LONG_PROMPT_TOKENS = 100_000
HAIKU_LONG = Price(0.50, 2.50, 0.625, 0.05)


def price_for(model: str, prompt_tokens: int) -> Price:
    if model == "claude-haiku-5-5" and prompt_tokens > HAIKU_LONG_PROMPT_TOKENS:
        return HAIKU_LONG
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
